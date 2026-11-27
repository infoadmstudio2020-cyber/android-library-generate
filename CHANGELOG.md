# Changelog: RONi Android Library Generator

All notable changes to this project are documented in this file.

## [0.1.3.7] - 2026-11-13

### Full Offline UI Rendering — Zero CDN

- **Self-Hosted Typography**: Montserrat, JetBrains Mono and Noto Sans Bengali are now bundled as seven variable-font `woff2` binaries under `assets/fonts` (312 KB total) and declared through local `@font-face` rules in `css/base/fonts.css`. All `fonts.googleapis.com` / `fonts.gstatic.com` preconnect and stylesheet links were removed from `index.html`.
- **Self-Hosted Icon System**: Material Symbols Outlined is bundled locally and subset to the 470 glyphs the application actually references — 327 KB instead of the 4 MB upstream binary — while preserving the full `FILL` / `GRAD` / `opsz` / `wght` variable axes and the `liga` table, so all 722 icon usages render identically with no network.
- **Zero CDN Fallbacks**: Removed the `cdnjs.cloudflare.com` JSZip fallback. `js/vendor/jszip.min.js` is now the single, authoritative copy.
- **Offline Diagnostics Engine**: New `js/app/core/OfflineDiagnostics.js` verifies self-hosted typography, icon ligature resolution (measured via a real glyph width probe, not a font-face lookup), the local vendor bundle, absence of remote render-blocking references, IndexedDB availability and serving context — without issuing a single network request.
- **Offline Readiness UI**: Added a live offline badge to the status bar and a full Offline Readiness panel in Settings with per-subsystem pass/warn/fail rows and a one-click re-run action.
- **Graceful Icon Fallback**: If the icon font ever fails to decode, raw ligature words are suppressed (`html.icon-font-missing`) instead of leaking `folder_open`-style text into the layout.
- **Version Synchronization**: Synchronized `v0.1.3.7` across `version.json`, `package.json`, `index.html`, `Sidebar.js`, `Toolbar.js`, `DownloadsPage.js`, `VersionManagerPage.js`, `README.md` and documentation.
- **Zero Regressions**: Preserved 100% Vanilla JS ES6 Native Modules, IndexedDB persistence, Android WebView compatibility, and verified all automated test suites.

### Dual Publish Mode (2026-11-27)

- **Mode Selector**: The GitHub Publisher page now offers two explicit publishing modes — `Current Mode — Full Validation` (default) and `Quick Publish — Skip Mandatory Preflight`. The selection is persisted in `gh_settings.publishMode` and passed to `GitHubPublisher.publish({ mode })`.
- **Current Mode (unchanged)**: Still runs the mandatory 7-step `PublishValidationWizard`, the full `GitHubValidator.validate()` report and the strict tag-conflict check. Existing tags are never overwritten.
- **Quick Publish**: Skips the mandatory 7-step preflight and runs `GitHubValidator.validateEssentials()` instead — token, owner/repository name, semver, branch and project-file checks — then executes the normal Blobs → Tree → Commit → Branch Reference → Tag → Release → History pipeline.
- **Tag Safety**: In Quick mode an existing version tag is reused only when it already points at the current branch HEAD; a tag pointing at a different commit aborts the publish with a conflict message. The 422 `Reference already exists` race is handled the same way.
- **Release Idempotency**: `GitHubRelease.getByTag()` / `GitHubApi.getReleaseByTag()` let the publisher reuse an existing release instead of failing with a 422.
- **New Module**: `js/app/modules/github/PublishMode.js` is the single source of truth for mode ids, normalization and bilingual labels.
- **Tests**: Added `test/test-dual-publish-mode.js` (14 checks) covering mode normalization, settings persistence, essential validation, both publish paths, tag reuse/conflict, the 422 race and release idempotency. All 21 suites pass.

## [0.1.3.6] - 2026-11-01

### Added
- **JitPack Build Log Retry System**: Introduced a dedicated `#jp-retry-log-btn` and error alert banner retry button (`#jp-retry-banner-btn`) in `JitPackPage.js`. Supports manual re-fetch, retry counter tracking, and optional automated retry timers on build log fetch timeouts or network failures.
- **Screen Center-Aligned Popup Dialog System**: Redesigned modal popup styles in `css/components/modals.css` and `css/responsive/mobile.css` ensuring modal dialogs are centered across both desktop and mobile screens (`margin: auto`, `align-items: center`, `justify-content: center`). Added responsive sizing (`.modal-sm`, `.modal-lg`, `.modal-xl`, `.modal-full`) and safe viewport bounds.
- **Ecosystem Version Management Mobile Optimization**: Added dedicated responsive CSS rules in `css/pages/ecosystem-manager.css` for 768px and 480px viewports, enabling stacked HUD cards, touch-scrollable version matrices, and fluid action toolbars.

### Changed
- **Version Synchronization**: Synchronized project version to `v0.1.3.6` across `version.json`, `package.json`, `index.html`, `Sidebar.js`, `Toolbar.js`, `DownloadsPage.js`, `VersionManagerPage.js`, and comprehensive documentation.

## [0.1.3.5] - 2026-11-01

### Fixed
- **ManifestPage EventBus & Empty State Navigation**: Resolved missing `eventBus` import in `ManifestPage.js` and wired `#manifest-empty-goto-gen-btn` to smoothly navigate to the Project Generator when no manifest files are detected.
- **Downloads & Release ZIP Action Integration**: Fortified release package download buttons in `DownloadsPage.js` and `VersionManagerPage.js` with `WebViewBridge.downloadFile` to prevent silent download drops in Android WebViews and constrained browser environments.
- **Global Unhandled Rejection Guard**: Enhanced startup error handling in `index.html` with an `unhandledrejection` event listener, guaranteeing that dynamic module import failures in restricted `file://` or legacy WebView environments display clear diagnostic messages with `WebViewAssetLoader` guidance.

### Added
- **Comprehensive Project Audit & Verification Suite (`test/test-v0135-project-audit-and-compatibility.js`)**: Rigorous automated test suite verifying version metadata synchronization, module imports, error boundaries, empty state button contracts, and cross-browser/WebView capabilities.

## [0.1.3.4] - 2026-11-01

### Added
- **Android WebView & Cross-Platform Bridge (`WebViewBridge.js`)**: Comprehensive environment probing detecting Android WebView, display mode, serving protocols (`https`, `file:`, `appassets.androidplatform.net`), and native `window.AndroidBridge` interface.
- **Resilient File Download Engine**: Unified multi-tier download strategy routing through native `AndroidBridge.saveFile` / `downloadBlob`, browser Blob download with safe 60s delayed revocation (preventing thread-cancellation bugs), and Base64 Data URL fallback for restricted WebViews.
- **File Picker DOM-Attachment Protection**: Fortified `ZipService.pickAndImport` and `WebViewBridge.openFilePicker` with DOM body attachment, ensuring WebChromeClient `onShowFileChooser` detects file pick triggers across all Android versions.
- **Android WebView Integration Guide (`docs/android-webview-integration.md`)**: Full architectural guide with complete, production-tested Kotlin and Java implementations for AndroidX `WebViewAssetLoader`, `WebChromeClient`, `@JavascriptInterface`, download listeners, and permissions.
- **Browser & WebView Diagnostics Panel**: Integrated interactive diagnostics in SettingsPage displaying live status for ES Modules, IndexedDB, Fetch API, JSZip, and native bridge connectivity with 1-click self-tests.

### Fixed
- **Synchronous `revokeObjectURL` Lifecycle Bug**: Removed premature `URL.revokeObjectURL(url)` invocations across `ZipService`, `EditorModule`, `ConsoleService`, `ManifestPage`, `JitPackPage`, `GradlePage`, and `VersionManagerPage` that previously broke downloads on Android WebView and mobile browsers.
- **Native Clipboard Bridge Extension**: Extended `ClipboardUtil.js` to automatically utilize native `window.AndroidBridge.copyToClipboard` when available before falling back to `navigator.clipboard` and `document.execCommand('copy')`.

## [0.1.3.3] - 2026-11-01

### Fixed
- **Runtime Dynamic Import Resolution**: Fixed relative module import in `js/app/pages/EcosystemManagerPage.js` from `../../core/EventBus.js` to `../core/EventBus.js`, resolving the browser console error `Failed to fetch dynamically imported module: http://127.0.0.1:5502/js/app/pages/EcosystemManagerPage.js`.

### Added
- **NativeRuntime Ecosystem – GitHub & JitPack Library Version Manager**: Centralized ecosystem dashboard monitoring all registered Android library repositories across the NativeRuntime ecosystem.
- **Multi-Source Version Comparison Matrix**: Real-time cross-checking between declared project versions in build files, published GitHub Releases, Git Tags, and JitPack Maven builds.
- **Automated SemVer Comparator Engine**: Robust semantic versioning module (`VersionComparator.js`) supporting `v` prefixes, major/minor/patch precedence, pre-release identifiers (`alpha`, `beta`, `rc`), build metadata, and 8-tier status determination.
- **JitPack Live Diagnostics & Build Monitor**: Real-time polling of JitPack API build records, build status classification (`ok`, `error`, `building`, `unknown`), raw build log retrieval with error snippets, and direct links to JitPack web pages.
- **Cross-Library Dependency Topology Graph & Matrix**: Interactive SVG dependency diagram, inter-library dependency matrix, detection of outdated dependencies, missing ecosystem registrations, version conflicts, and cycle detection (DFS-based circular dependency guard).
- **Automated GitHub Repository Discovery & Android Library Detection**: Scanner module (`EcosystemScanner.js`) examining topics, descriptions, language indicators, and manifest/Gradle files with multi-repository batch registration and duplicate prevention.
- **IndexedDB Schema Migration (v2)**: Seamless database schema upgrade introducing `ecosystem_libraries`, `ecosystem_groups`, and `ecosystem_cache` object stores alongside in-memory fallback mappings.
- **Comprehensive Automated Test Suite**: Added `test/test-ecosystem-version-manager.js` covering 100% of ecosystem features, unit tests, integration tests, and verifying zero regressions across all 14 test suites.

## [0.1.3.2] - 2026-10-28

### Added
- **100% Offline Usability**: Bundled local vendor script `js/vendor/jszip.min.js` (96 KB) ensuring zero network dependencies for project archiving and export.
- **Cross-Platform Clipboard Utility**: Implemented `ClipboardUtil` in `js/app/core/ClipboardUtil.js` providing dual-mode clipboard support (`navigator.clipboard.writeText` with resilient `document.execCommand('copy')` fallback for Android WebView and `file://` contexts).
- **Dedicated Spinner UI Component**: Added `css/components/spinners.css` providing smooth CSS loading spinners (`spinner-xs`, `spinner-sm`, `spinner-md`, `spinner-lg`, `spinner-xl`) with button alignment rules to prevent UI breaks and layout shifts during async operations.
- **Project Documentation & QA Standards**: Added `docs/architecture.md`, `docs/file-structure.md`, `tests/manual-test-checklist.md`, `tests/test-report.md`, and `LICENSE`.
- **Automated Verification Suite**: Added `test/test-v0131-offline-optimization.js` validating version synchronization, offline vendor bundles, clipboard fallback, and schema output.

### Changed
- Refactored clipboard copying across all modules (`AIProjectSpecGenerator`, `EditorModule`, `ManifestPage`, `GradlePage`, `JitPackPage`, `EnvironmentPage`, `ConflictResolverPage`, `GHCommitPage`, `GHActionsWizardPage`, `LogsPage`) to use `ClipboardUtil`.
- Updated mobile viewport in `index.html` to remove restrictive `user-scalable=no, maximum-scale=1.0` constraints, ensuring full accessibility and ergonomics in Android WebView and modern browsers.
- Synchronized version `0.1.3.1` across `version.json`, `index.html`, `Sidebar.js`, `Toolbar.js`, `DownloadsPage.js`, `VersionManagerPage.js`, and `AIProjectSpecGenerator.js`.

### Fixed
- Fixed un-styled spinner elements breaking modal card alignment in GitHub Import and testing views.
- Fixed button line-wrapping during async validation operations.
- Removed obsolete backup directories and temporary callback files to ensure a lean, clean repository structure.

---

## [0.1.3.0] - 2026-10-27
- Added "Export Required Information Schema" modal in Templates page.
- Upgraded AST Gradle Helper with strict brace balance verification.
- Introduced Android Library standalone template.

## [0.1.2.9] - 2026-10-27
- Enhanced AGP 8.10.1 and Gradle 8.13 compatibility matrix.
- Added duplicate class collision guard and D8 packaging protections.

## [0.1.2.8] - 2026-10-27
- Full English and Bengali bilingual support.
- Production stability upgrade and multi-module project analysis.
