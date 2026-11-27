/**
 * Automated Verification Suite for RONi Android Library Generator v0.1.3.7:
 *
 * Verification Areas:
 * 1. Complete Version 0.1.3.7 Metadata Synchronization
 * 2. Zero external CDN references in the shipped shell
 * 3. Self-hosted typography bundle (files + @font-face declarations)
 * 4. Self-hosted Material Symbols icon font + glyph coverage manifest
 * 5. OfflineDiagnostics engine contract
 * 6. Offline readiness UI (status bar badge + Settings panel)
 * 7. Local-only vendor bundle (JSZip)
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const read = rel => fs.readFileSync(path.join(rootDir, rel), 'utf8');
const exists = rel => fs.existsSync(path.join(rootDir, rel));

console.log('\n======================================================');
console.log(' RONi Android Library Generator v0.1.3.7 Verification ');
console.log('======================================================\n');

// ── Test 1: Version 0.1.3.7 Metadata Synchronization ───────────────────────
console.log('▶ Test 1: Complete Version 0.1.3.7 Metadata Synchronization');

const versionJson = JSON.parse(read('version.json'));
assert.strictEqual(versionJson.currentVersion, '0.1.3.7', 'version.json currentVersion must be 0.1.3.7');
assert.strictEqual(versionJson.previousVersion, '0.1.3.6', 'previousVersion must be 0.1.3.6');
assert(Array.isArray(versionJson.changelog['0.1.3.7']), '0.1.3.7 changelog must exist');
assert(versionJson.changelog['0.1.3.7'].length >= 6, '0.1.3.7 must have detailed changelog entries');
assert(Array.isArray(versionJson.changelog['0.1.3.6']), '0.1.3.6 changelog must be preserved');

const pkgJson = JSON.parse(read('package.json'));
assert.strictEqual(pkgJson.version, '0.1.3.7', 'package.json must be 0.1.3.7');

const indexHtml = read('index.html');
assert(indexHtml.includes('RONi Android LibGen v0.1.3.7'), 'index.html title must be v0.1.3.7');
assert(indexHtml.includes('(v0.1.3.7)'), 'index.html description must be v0.1.3.7');

assert(read('js/app/ui/Sidebar.js').includes('v0.1.3.7'), 'Sidebar.js must display v0.1.3.7');
assert(read('js/app/ui/Toolbar.js').includes('v0.1.3.7'), 'Toolbar.js must display v0.1.3.7');
assert(read('js/app/pages/DownloadsPage.js').includes('RONiAndroidLibraryGenerator-v0.1.3.7.zip'),
  'DownloadsPage must link to the v0.1.3.7 package');
assert(read('js/app/pages/VersionManagerPage.js').includes('RONiAndroidLibraryGenerator-v0.1.3.7.zip'),
  'VersionManagerPage must link to the v0.1.3.7 package');
assert(read('README.md').includes('v0.1.3.7'), 'README.md must reference v0.1.3.7');
assert(read('CHANGELOG.md').includes('[0.1.3.7]'), 'CHANGELOG.md must contain a [0.1.3.7] section');

console.log('✅ Test 1 Passed: v0.1.3.7 synchronized across all metadata.\n');

// ── Test 2: Zero External CDN References ───────────────────────────────────
console.log('▶ Test 2: Zero External CDN References in the Shipped Shell');

assert(!indexHtml.includes('fonts.googleapis.com'), 'index.html must not reference fonts.googleapis.com');
assert(!indexHtml.includes('fonts.gstatic.com'), 'index.html must not reference fonts.gstatic.com');
assert(!indexHtml.includes('cdnjs.cloudflare.com'), 'index.html must not reference cdnjs');
assert(!indexHtml.includes('preconnect'), 'index.html must not preconnect to any remote origin');
assert(!indexHtml.includes('document.write'), 'index.html must not inject remote fallback scripts');

// No shipped CSS may pull a remote font or stylesheet
const cssFiles = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(path.join(rootDir, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) walk(rel);
    else if (entry.name.endsWith('.css')) cssFiles.push(rel);
  }
})('css');

for (const file of cssFiles) {
  const css = read(file);
  assert(!/url\(\s*['"]?https?:\/\//i.test(css), `${file} must not load a remote asset`);
  assert(!/@import\s+url\(\s*['"]?https?:\/\//i.test(css), `${file} must not @import a remote stylesheet`);
}

console.log(`✅ Test 2 Passed: ${cssFiles.length} stylesheets and the shell are fully local.\n`);

// ── Test 3: Self-Hosted Typography ─────────────────────────────────────────
console.log('▶ Test 3: Self-Hosted Typography Bundle');

assert(exists('css/base/fonts.css'), 'css/base/fonts.css must exist');
const fontsCss = read('css/base/fonts.css');

for (const family of ['Montserrat', 'JetBrains Mono', 'Noto Sans Bengali']) {
  assert(fontsCss.includes(`font-family: '${family}'`), `fonts.css must declare ${family}`);
}

const fontFiles = fs.readdirSync(path.join(rootDir, 'assets/fonts')).filter(f => f.endsWith('.woff2'));
assert(fontFiles.length >= 8, `assets/fonts must contain the full bundle (found ${fontFiles.length})`);

for (const file of fontFiles) {
  const buf = fs.readFileSync(path.join(rootDir, 'assets/fonts', file));
  assert(buf.length > 1000, `${file} must not be empty`);
  assert.strictEqual(buf.subarray(0, 4).toString('ascii'), 'wOF2', `${file} must be a valid WOFF2 binary`);
  assert(fontsCss.includes(`assets/fonts/${file}`), `fonts.css must reference ${file}`);
}

// Every url() in fonts.css must resolve to a real file from css/base/
const unresolved = [];
for (const m of fontsCss.matchAll(/url\('([^']+)'\)/g)) {
  const resolved = path.resolve(rootDir, 'css/base', m[1]);
  if (!fs.existsSync(resolved)) unresolved.push(`${m[1]} -> ${resolved}`);
}
assert.strictEqual(unresolved.length, 0,
  `Every @font-face src must resolve from css/base/ (broken: ${unresolved.join(', ')})`);

// Bengali coverage is what makes the বাংলা UI work offline
assert(fontFiles.some(f => f.startsWith('noto-sans-bengali') && f.includes('bengali')),
  'Bengali subset must be bundled for offline বাংলা rendering');
assert(fontsCss.includes('unicode-range'), 'fonts.css must declare unicode-range subsets');

console.log(`✅ Test 3 Passed: ${fontFiles.length} local font binaries declared with unicode ranges.\n`);

// ── Test 4: Self-Hosted Icon Font & Glyph Coverage ─────────────────────────
console.log('▶ Test 4: Self-Hosted Material Symbols Icon Font');

assert(fontsCss.includes("font-family: 'Material Symbols Outlined'"),
  'fonts.css must declare the Material Symbols family');
assert(fontsCss.includes('assets/fonts/material-symbols-outlined.woff2'),
  'fonts.css must point at the local icon binary');
assert(fontsCss.includes('font-feature-settings: \'liga\''),
  'Icon base class must enable the liga feature');
assert(fontsCss.includes('font-display: block'),
  'Icon font must use font-display: block to suppress raw ligature text');
assert(fontsCss.includes('html.icon-font-missing'),
  'fonts.css must ship the icon-font-missing fallback guard');

const iconBuf = fs.readFileSync(path.join(rootDir, 'assets/fonts/material-symbols-outlined.woff2'));
assert.strictEqual(iconBuf.subarray(0, 4).toString('ascii'), 'wOF2', 'Icon font must be a valid WOFF2');
assert(iconBuf.length < 600 * 1024, `Icon font must stay subsetted (found ${Math.round(iconBuf.length / 1024)} KB)`);

const manifest = JSON.parse(read('assets/fonts/icon-manifest.json'));
assert(manifest.family === 'Material Symbols Outlined', 'Manifest must describe the icon family');
assert(manifest.icons.length >= 400, 'Manifest must list the subsetted glyph set');
assert(manifest.axes && manifest.axes.FILL && manifest.axes.wght, 'Manifest must record the variable axes');

// Every icon name referenced in the shipped JS must exist in the subset manifest
const iconSet = new Set(manifest.icons);
const referenced = new Set();
const spanPattern = /material-symbols-outlined[^>]*>\s*([a-z0-9_]+)\s*</g;
const jsFiles = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(path.join(rootDir, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) walk(rel);
    else if (entry.name.endsWith('.js') && !rel.includes('/vendor/')) jsFiles.push(rel);
  }
})('js');

for (const file of jsFiles) {
  const src = read(file);
  let m;
  while ((m = spanPattern.exec(src)) !== null) referenced.add(m[1]);
}

const uncovered = [...referenced].filter(name => !iconSet.has(name));
assert.strictEqual(uncovered.length, 0,
  `Every referenced icon must be in the subset (missing: ${uncovered.slice(0, 8).join(', ')})`);
assert(referenced.size >= 100, `Expected a broad icon surface (found ${referenced.size})`);

console.log(`✅ Test 4 Passed: ${referenced.size} referenced icons all covered by the ${manifest.icons.length}-glyph subset.\n`);

// ── Test 5: OfflineDiagnostics Engine Contract ─────────────────────────────
console.log('▶ Test 5: OfflineDiagnostics Engine Contract');

assert(exists('js/app/core/OfflineDiagnostics.js'), 'OfflineDiagnostics module must exist');
const diag = read('js/app/core/OfflineDiagnostics.js');

assert(diag.includes('export const offlineDiagnostics'), 'Module must export a singleton');
assert(diag.includes('export class OfflineDiagnostics'), 'Module must export the class');
for (const checkId of ['typography', 'icons', 'vendor', 'remote', 'storage', 'protocol']) {
  assert(diag.includes(`'${checkId}'`), `Diagnostics must implement the "${checkId}" check`);
}
assert(diag.includes('document.fonts.load'), 'Diagnostics must probe real font loading');
assert(diag.includes('#measureIcon'), 'Diagnostics must measure icon ligature rendering');
assert(diag.includes('icon-font-missing'), 'Diagnostics must toggle the icon fallback class');
assert(!/fetch\s*\(/.test(diag), 'Diagnostics must never issue a network request');

console.log('✅ Test 5 Passed: Diagnostics engine covers all six subsystems without network access.\n');

// ── Test 6: Offline Readiness UI ───────────────────────────────────────────
console.log('▶ Test 6: Offline Readiness UI Surfaces');

const statusBar = read('js/app/ui/StatusBar.js');
assert(statusBar.includes('offlineDiagnostics'), 'StatusBar must consume the diagnostics engine');
assert(statusBar.includes('status-offline'), 'StatusBar must render the offline badge');
assert(statusBar.includes('document.fonts.ready'), 'StatusBar must wait for fonts before judging readiness');

const settingsPage = read('js/app/pages/SettingsPage.js');
assert(settingsPage.includes('offlineDiagnostics'), 'SettingsPage must consume the diagnostics engine');
assert(settingsPage.includes('sect-offline'), 'SettingsPage must render the Offline Readiness card');
assert(settingsPage.includes('offline-checks'), 'SettingsPage must render the per-check list');
assert(settingsPage.includes('btn-run-offline-check'), 'SettingsPage must offer a re-run action');

const statusCss = read('css/layout/statusbar.css');
assert(statusCss.includes('#status-offline'), 'statusbar.css must style the offline badge');
assert(statusCss.includes('data-state="degraded"'), 'statusbar.css must style the degraded state');

console.log('✅ Test 6 Passed: Status bar badge and Settings panel are wired.\n');

// ── Test 7: Local-Only Vendor Bundle ───────────────────────────────────────
console.log('▶ Test 7: Local-Only Vendor Bundle');

assert(exists('js/vendor/jszip.min.js'), 'js/vendor/jszip.min.js must exist');
const jszip = fs.readFileSync(path.join(rootDir, 'js/vendor/jszip.min.js'));
assert(jszip.length > 50000, 'Vendored JSZip must be the real library');
assert(indexHtml.includes('js/vendor/jszip.min.js'), 'index.html must load the local JSZip');
assert(indexHtml.indexOf('js/vendor/jszip.min.js') < indexHtml.indexOf('js/app.js'),
  'JSZip must load before the app bootstrap');

console.log('✅ Test 7 Passed: Vendor bundle is local and correctly ordered.\n');

console.log('🎉 ALL v0.1.3.7 OFFLINE UI VERIFICATION TESTS PASSED! (100%)');
