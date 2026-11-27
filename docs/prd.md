# Requirements Document

## 1. Application Overview

- **Application Name**: RONi Android Library Generator
- **Application Version**: v0.1.3.7 (Full Offline UI Rendering Release)
- **Application Description**: A client-side, zero-build, offline-first Single Page Application (SPA) designed to scaffold, configure, preview, and package production-ready Android library templates and boilerplate code. Version 0.1.3.7 delivers complete offline UI independence by eliminating all external CDN dependencies (fonts, icons, and vendor script fallbacks), bundling all assets locally, and adding in-app offline diagnostic status indicators.

## 2. User & Usage Scenarios

### 2.1 Target Users
- Android developers creating reusable library modules and sample integration projects.
- Developers operating in air-gapped, low-connectivity, or restricted enterprise network environments.
- Engineers integrating the generator inside Android WebView applications via local asset loaders.

### 2.2 Core Usage Scenarios
- **Air-Gapped Library Generation**: Configuring library metadata, features, and code templates, and exporting a fully structured ZIP archive without requiring an active internet connection.
- **Embedded WebView Execution**: Running the complete generator UI and export engine inside an Android host app using local asset loading without external network calls or CORS blocks.
- **Environment Diagnostics**: Verifying that all typography, iconography, and vendor packages are loaded from local bundles rather than external CDNs.

## 3. Page Structure & Feature Specifications

### 3.1 Information Architecture

```text
RONi Android Library Generator (v0.1.3.7)
├── Header / Navigation Bar
│   ├── Application Branding & Version Badge (v0.1.3.7)
│   └── Offline Status Indicator
├── Main Workspace
│   ├── Module Configuration Panel
│   ├── Feature & Dependency Selector
│   ├── Code & Manifest Previewer
│   └── ZIP Package Exporter
├── Diagnostics & Settings Modal / View
│   ├── Offline Readiness Diagnostics Panel
│   ├── Local Asset Integrity Status (Fonts, Icons, Vendor Scripts)
│   └── Version & Changelog Summary
└── Status Bar (Bottom)
    ├── Network Isolation State (100% Offline Badge)
    └── Generation Engine Status
```

### 3.2 Page & Module Feature Specifications

#### 3.2.1 Global UI & Asset Management
- **Local Typography Bundle**:
  - Loads all font families (`Montserrat`, `JetBrains Mono`, `Noto Sans Bengali`) strictly from local relative paths (`assets/fonts/*.woff2`) using local `@font-face` definitions.
  - Completely removes all preconnect, dns-prefetch, and stylesheet links pointing to `fonts.googleapis.com` or `fonts.gstatic.com`.
- **Local Icon System**:
  - Self-hosts the Material Symbols Outlined font files (`.woff2`) via local `@font-face` declarations to support all in-app icon glyphs.
  - Provides CSS fallback rules preventing icons from collapsing into raw text ligatures if font rendering is delayed.
- **Local-Only Vendor Dependencies**:
  - Loads vendor scripts (e.g., JSZip) exclusively from local project directories without dynamic remote CDN fallback scripts.

#### 3.2.2 Navigation & Status Bar
- **Version Display**: Displays `v0.1.3.7` across top navigation, metadata tags, and footer info.
- **Offline Readiness Indicator**: Shows a visual indicator confirming that the application UI is operating entirely on local bundles with zero external network requests.

#### 3.2.3 Diagnostics & Settings Panel
- **Self-Check Diagnostics Tool**:
  - Runs an automated in-memory check to verify resolution of local font assets, icon font availability, and vendor modules (e.g., JSZip object availability).
  - Reports individual pass/fail status for each subsystem without making network requests.
- **Changelog & Release Notes Viewer**: Displays the v0.1.3.7 release notes highlighting complete self-hosted asset support and zero-CDN architecture.

#### 3.2.4 Workspace & Generator (Preserved Core Features)
- **Project Configuration**: Input package name, library name, minimum SDK, target SDK, and architecture options.
- **Feature Selection**: Toggle predefined Android library modules, utility extensions, and sample companion apps.
- **File Preview & ZIP Export**: Generates and compresses Android library templates into a `.zip` file entirely in-browser using local JSZip.

## 4. Business Rules & Core Logic

1. **Zero External Network Requests**: The application must make zero requests to external domains (`fonts.googleapis.com`, `fonts.gstatic.com`, `cdnjs.cloudflare.com`, etc.) during initialization, rendering, or user interactions.
2. **Local Path Resolution**: All asset URLs in HTML, CSS, and JS must use relative paths compatible with local `file://` execution and Android `WebViewAssetLoader`.
3. **No Build Step Constraint**: All scripts remain pure Vanilla JS ES6 modules with standard HTML5 and CSS3; no bundler, transpiler, or node runtime is required for serving.
4. **Graceful Icon Rendering**: Icon containers must specify appropriate font families and fallback styling to avoid layout shift or raw ligature string display.
5. **Version Consistency**: Version identifier `0.1.3.7` must be synchronized across `version.json`, `package.json`, `index.html` title/meta, diagnostics panel, and footer.
6. **Backward Compatibility**: All existing library generation routines, output file structures, and automated browser test suites must remain fully functional.

## 5. Exceptions & Edge Cases

| Scenario | Condition | System Behavior |
|---|---|---|
| Font rendering delay | System takes time to decode local `.woff2` files | Display system fallback fonts (`sans-serif`, `monospace`) smoothly without breaking page layout. |
| Icon font loading issue | Icon `.woff2` fails to load or parse | Fallback styling applies standard symbol bounding boxes rather than overflowing unformatted ligature strings. |
| Diagnostics self-check failure | Local vendor library (e.g., JSZip) or asset missing | Diagnostics panel highlights the specific missing asset and flags offline readiness as degraded. |
| Air-gapped network state | No internet connection present on host machine | Application functions with 100% feature availability and UI fidelity. |

## 6. Acceptance Criteria

1. Launching `index.html` with network access disabled (browser offline mode or air-gapped machine) renders all typography (Montserrat, JetBrains Mono, Noto Sans Bengali) and Material Symbols icons with identical visual fidelity to connected mode.
2. Browser developer tools network panel shows zero outbound requests to external hosts (`googleapis.com`, `gstatic.com`, CDNs) upon loading and using all app features.
3. The diagnostics panel correctly checks and displays green / healthy status for local fonts, local icon font, and local JSZip library.
4. Project configuration, code preview, and ZIP archive generation succeed completely offline.
5. Application version displays as `0.1.3.7` across `version.json`, `package.json`, `index.html`, and in-app status bars.
6. The application runs and generates archives within an Android WebView using `WebViewAssetLoader` without asset loading or security errors.
7. Existing test suites pass without regression.

## 7. Out of Scope for Current Release

- Introducing Node-based build pipelines or frontend framework migrations (e.g., React, Vue, Vite, Webpack).
- Cloud-based remote compilation or server-side APK building.
- User authentication or remote cloud project synchronization.
