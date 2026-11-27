# RONi Android Library Generator

**Version**: v0.1.3.7 (Previous: v0.1.3.6, v0.1.3.5)  
**Distribution Package**: `RONiAndroidLibraryGenerator-v0.1.3.7.zip`

RONi Android Library Generator is a high-performance, 100% offline-capable, standalone developer workstation for scaffolding, configuring, and publishing modern Android libraries and companion demonstration applications to JitPack, Maven Central, and GitHub Packages.

---

## What's New in v0.1.3.7 — Full Offline UI Rendering

1. **Self-Hosted Typography (zero CDN)**:
   - Montserrat, JetBrains Mono and Noto Sans Bengali ship as seven variable-font `woff2` binaries in `assets/fonts` (312 KB total).
   - Declared through local `@font-face` rules in `css/base/fonts.css` with latin, latin-ext and bengali `unicode-range` subsets.
   - Every `fonts.googleapis.com` / `fonts.gstatic.com` preconnect and stylesheet link removed from `index.html`.

2. **Self-Hosted Icon System**:
   - Material Symbols Outlined is bundled locally and subset to the 470 glyphs the app actually references — 327 KB instead of the 4 MB upstream binary.
   - Full `FILL` / `GRAD` / `opsz` / `wght` variable axes and the `liga` table are preserved, so all 722 icon usages render unchanged.
   - `font-display: block` plus an `html.icon-font-missing` guard prevent raw ligature words from ever leaking into the layout.

3. **Zero CDN Fallbacks**:
   - The `cdnjs.cloudflare.com` JSZip fallback is gone; `js/vendor/jszip.min.js` is the single authoritative copy.

4. **Offline Diagnostics Engine**:
   - New `js/app/core/OfflineDiagnostics.js` verifies typography, icon ligature resolution (measured with a real glyph-width probe), the local vendor bundle, remote-reference absence, IndexedDB availability and serving context — without a single network request.
   - Live offline badge in the status bar and a full Offline Readiness panel in Settings with per-subsystem pass/warn/fail rows.

5. **Complete Metadata Synchronization**:
   - Fully synchronized to `v0.1.3.7` across `version.json`, `package.json`, `index.html`, `Sidebar.js`, `Toolbar.js`, `DownloadsPage.js`, `VersionManagerPage.js` and documentation.

---

## Architectural Highlights

- **Pure ES6+ Native Modules**: Zero React, zero build-step overhead, zero node runtime required at run-time.
- **IndexedDB & Local Storage Persistence**: Complete project structure preserved across sessions.
- **Android WebView Ready**: First-class support for `WebViewAssetLoader`, Android Native Bridges, and touch-optimized gestures.
- **Bundled Offline JSZip**: High-speed project export, packaging, and validation right inside the browser.
- **Automated Verification**: Comprehensive regression test suites covering AST brace-aware patchers, D8 packaging guards, and ecosystem managers.
