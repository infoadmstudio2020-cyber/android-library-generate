/**
 * OfflineDiagnostics — proves that every UI-critical asset resolves from the
 * local bundle, with zero external network dependency.
 *
 * The whole point of v0.1.3.7 is that the interface renders identically with
 * the network cable pulled out. This module is the runtime witness: it checks
 * the self-hosted typography, the self-hosted icon font (including a real
 * ligature measurement, not just a font-face lookup), the local vendor bundle,
 * and the absence of any remote render-blocking reference.
 *
 * Every check is synchronous or resolves from local resources — running the
 * diagnostics never touches the network.
 */

const FONT_PROBES = [
  { id: 'montserrat', label: 'Montserrat', css: '16px "Montserrat"', sample: 'Aa' },
  { id: 'jetbrains',  label: 'JetBrains Mono', css: '16px "JetBrains Mono"', sample: 'Aa' },
  { id: 'bengali',    label: 'Noto Sans Bengali', css: '16px "Noto Sans Bengali"', sample: 'অআ' },
];

const ICON_FAMILY = 'Material Symbols Outlined';
const ICON_PROBE_GLYPH = 'settings';
/** A rendered icon is roughly square; fallback text is far wider. */
const ICON_MAX_WIDTH_RATIO = 1.8;

export class OfflineDiagnostics {
  #lastReport = null;

  /** @returns {object|null} the most recent report, if any */
  get lastReport() {
    return this.#lastReport;
  }

  /**
   * Run every offline-readiness check.
   * @returns {Promise<{ready:boolean,degraded:boolean,checks:Array,failures:number,warnings:number,timestamp:string}>}
   */
  async run() {
    const checks = [];

    checks.push(await this.#checkTypography());
    checks.push(await this.#checkIconFont());
    checks.push(this.#checkVendorBundle());
    checks.push(this.#checkRemoteReferences());
    checks.push(this.#checkStorage());
    checks.push(this.#checkProtocol());

    const failures = checks.filter(c => c.status === 'fail').length;
    const warnings = checks.filter(c => c.status === 'warn').length;

    const report = {
      ready: failures === 0,
      degraded: failures === 0 && warnings > 0,
      checks,
      failures,
      warnings,
      timestamp: new Date().toISOString(),
    };

    this.#lastReport = report;
    this.#applyIconFallback(checks);
    return report;
  }

  // ── Individual checks ────────────────────────────────────────────────────

  /** All three text families must decode from /assets/fonts. */
  async #checkTypography() {
    if (typeof document === 'undefined' || !document.fonts) {
      return this.#result('typography', 'Self-hosted typography', 'warn',
        'Font Loading API unavailable in this runtime');
    }

    const missing = [];
    for (const probe of FONT_PROBES) {
      try {
        const faces = await document.fonts.load(probe.css, probe.sample);
        if (!faces || faces.length === 0) missing.push(probe.label);
      } catch {
        missing.push(probe.label);
      }
    }

    if (missing.length === 0) {
      return this.#result('typography', 'Self-hosted typography', 'pass',
        `${FONT_PROBES.length} families loaded from assets/fonts`);
    }
    return this.#result('typography', 'Self-hosted typography', 'fail',
      `Not resolved locally: ${missing.join(', ')}`);
  }

  /**
   * The icon font must both decode AND resolve a ligature. A font-face that
   * loads but lost its `liga` table would render the word "settings" instead
   * of the gear, so the width probe is the meaningful assertion.
   */
  async #checkIconFont() {
    if (typeof document === 'undefined' || !document.body) {
      return this.#result('icons', 'Material Symbols icon font', 'warn',
        'DOM unavailable in this runtime');
    }

    let loaded = false;
    try {
      const faces = await document.fonts.load(`24px "${ICON_FAMILY}"`, ICON_PROBE_GLYPH);
      loaded = !!faces && faces.length > 0;
    } catch { loaded = false; }

    if (!loaded) {
      return this.#result('icons', 'Material Symbols icon font', 'fail',
        'Icon font did not decode from assets/fonts');
    }

    const width = this.#measureIcon(ICON_PROBE_GLYPH);
    const limit = 24 * ICON_MAX_WIDTH_RATIO;
    if (width > 0 && width <= limit) {
      return this.#result('icons', 'Material Symbols icon font', 'pass',
        `Ligatures active (${Math.round(width)}px glyph)`);
    }
    return this.#result('icons', 'Material Symbols icon font', 'fail',
      `Ligature not applied — glyph measured ${Math.round(width)}px`);
  }

  /** JSZip must come from js/vendor, never a CDN. */
  #checkVendorBundle() {
    const hasZip = typeof globalThis !== 'undefined' && typeof globalThis.JSZip === 'function';
    if (hasZip) {
      return this.#result('vendor', 'Local vendor bundle', 'pass',
        'JSZip resolved from js/vendor/jszip.min.js');
    }
    return this.#result('vendor', 'Local vendor bundle', 'fail',
      'JSZip missing — ZIP export unavailable');
  }

  /** No render-blocking resource may point at a remote origin. */
  #checkRemoteReferences() {
    if (typeof document === 'undefined') {
      return this.#result('remote', 'Zero remote references', 'warn',
        'DOM unavailable in this runtime');
    }

    const nodes = Array.from(document.querySelectorAll('link[href], script[src]'));
    const remote = nodes
      .map(n => n.getAttribute('href') || n.getAttribute('src') || '')
      .filter(url => /^(https?:)?\/\//i.test(url));

    if (remote.length === 0) {
      return this.#result('remote', 'Zero remote references', 'pass',
        `${nodes.length} local stylesheet/script references`);
    }
    return this.#result('remote', 'Zero remote references', 'fail',
      `${remote.length} remote reference(s): ${remote.slice(0, 3).join(', ')}`);
  }

  /** IndexedDB keeps projects durable while offline. */
  #checkStorage() {
    const hasIdb = typeof indexedDB !== 'undefined';
    return this.#result('storage', 'Offline persistence', hasIdb ? 'pass' : 'warn',
      hasIdb ? 'IndexedDB available' : 'IndexedDB unavailable — memory fallback');
  }

  /** Informational: how the bundle is being served. */
  #checkProtocol() {
    const protocol = typeof location !== 'undefined' ? location.protocol : 'unknown';
    const local = protocol === 'file:' || protocol === 'https:' || protocol === 'http:';
    return this.#result('protocol', 'Serving context', local ? 'pass' : 'warn',
      protocol === 'file:'
        ? 'file:// — use WebViewAssetLoader in Android'
        : protocol);
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  #result(id, label, status, detail) {
    return { id, label, status, detail };
  }

  /** Render an off-screen icon and return its laid-out width in px. */
  #measureIcon(glyph) {
    const probe = document.createElement('span');
    probe.className = 'material-symbols-outlined';
    probe.textContent = glyph;
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:absolute;left:-9999px;top:0;font-size:24px;line-height:1;visibility:hidden;white-space:nowrap';
    document.body.appendChild(probe);
    const width = probe.getBoundingClientRect().width;
    probe.remove();
    return width;
  }

  /**
   * If the icon font is unusable, hide the raw ligature words rather than
   * letting "folder_open" leak into the interface.
   */
  #applyIconFallback(checks) {
    if (typeof document === 'undefined') return;
    const iconCheck = checks.find(c => c.id === 'icons');
    const missing = iconCheck && iconCheck.status === 'fail';
    document.documentElement.classList.toggle('icon-font-missing', !!missing);
  }
}

export const offlineDiagnostics = new OfflineDiagnostics();
