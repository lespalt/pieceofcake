# Piece of Cake dependency inventory

Audit date 27 December 2026 · Hosted release `be187090c744a98197ca64fe` and the standalone build

**All six direct npm packages have a current purpose.** OpenAI translates whole recipes. The browser uses franc-min for language detection and displays saved translations or original text.

The [manifest](package.json) declares 6 packages. The [lockfile](package-lock.json) resolves 51 packages including 45 indirect ones. This Windows x64 installation has 25, all matching their locked versions. The remaining 26 are optional targets for other platforms. None needs manual pruning.

**Status** describes how the project uses each dependency. A conditional dependency has a working feature, tool or platform that needs it. Version freshness is listed separately.

## Direct npm dependencies

| Package and installed version | Purpose | Status and evidence |
| --- | --- | --- |
| `@fontsource-variable/dm-sans` 6.0.0 | Self-hosts the body, control and navigation font. | **Active** in both builds. [CSS](frontend/style.css#L2) |
| `@fontsource-variable/fraunces` 6.0.1 | Self-hosts the display font for titles and headings. | **Active** in both builds. [CSS](frontend/style.css#L3) |
| `franc-min` 6.2.0 | Detects English, French or German when recipe wording and language hints are ambiguous. This sets the instruction language and helps format units. | **Active** in both builds. [Detection](frontend/directions.js#L21) and [rendering](frontend/directions.js#L31) |
| `ipaddr.js` 2.5.0 | Classifies IP addresses before the local server retrieves recipe pages or photos. | **Active** in Vite development, preview and tests. [Page downloader](backend/node/fetch-page.js#L8) |
| `parse5` 8.1.1 | Parses HTML documents and fragments to extract recipes, text and photos. | **Active** in Vite development, preview and tests. [Page parser](backend/node/recipe-page.js#L2) |
| `vite` 8.4.6 | Runs local development and preview servers, mounts local API routes and builds both variants. | **Active** for local work and every deployment. [Configuration](vite.config.js) and [release command](deploy/run.mjs) |

The two URL import packages belong to the local Node server. The [hosted implementation](backend/php/fetch.php) uses PHP. Neither package is part of the browser JavaScript.

[Recipe display](frontend/app.js#L530) uses saved recipe translations, then saved per-step translations, then the original text. [Translation jobs](frontend/translations.js#L39) call the server when a recipe is saved. Neither build includes local machine translation models.

### Version check

The [npm outdated](https://docs.npmjs.com/cli/v11/commands/npm-outdated/) check against the public npm registry found one installed package with a newer release on the audit date.

| Installed package | Registry result | Interpretation |
| --- | --- | --- |
| [nanoid](https://www.npmjs.com/package/nanoid) 3.3.20 | 6.0.2 | PostCSS requests `^3.3.20` and npm selected 3.3.20 for that range. Leave the major version choice to PostCSS. |

This check covers installed npm packages. It does not measure maintenance activity, vulnerabilities or the patch level of software on the web server.

## Online services and hosting

| Dependency | Purpose | Status |
| --- | --- | --- |
| Apache, HTTPS, DirectoryIndex and mod_rewrite | Serves the site, routes requests to PHP and loads the active private release. | **Active** on the hosted site. [Entry point template](backend/index.php) and [rewrite rules](backend/htaccess) |
| PHP 8.2+ | Runs the account, cookbook, statistics, audit log and inference endpoints. | **Active** on the host. [Request handler](backend/php/app.php) |
| PHP sessions, JSON, hash, random, PCRE, filter, filesystem locks and rename | Sign-in, account separation, validation, password verification, data storage and consistent saves. | **Active**. [Accounts](backend/php/access.php) and [storage](backend/php/kitchen.php) |
| PHP cURL, mbstring, DOM, DOMXPath, libxml | Sends HTTP requests, converts encodings and parses HTML. The hosted app checks for cURL, mbstring and DOM before enabling AI. | **Active** for AI and link imports. [Feature check](backend/php/app.php#L87) |
| DNS, HTTP(S), user-selected recipe websites and their image hosts | Downloads a supplied recipe link and eligible cover image. Reads Schema.org Recipe JSON-LD, Open Graph and Twitter image tags locally. PHP uses public IPv4 lookups and built-in image metadata checks. | **Conditional** on imports. [Hosted downloader](backend/php/fetch.php) |
| OpenAI Responses API, `/v1/responses` | Structures pasted text, scanned photos and link excerpts. Translates entire recipes. Default model `gpt-6-luna`. | **Active** when AI is enabled. [Templates](backend/node/provider.js) and [dispatch](backend/php/recipe.php) |
| OpenAI Images API, `/v1/images/generations` | Generates missing cover photos. Default model `gpt-image-2.6-flare`. | **Conditional** on photo generation. [Cover generation](backend/node/recipe-cover.js) |
| OpenAI Models API, `/v1/models` and individual model lookups | Refreshes the admin catalog and checks availability. A local capability table limits compatible settings. | **Active** for administration and verification. [Model logic](backend/php/models.php) |

OpenAI requests use direct HTTP. There is no OpenAI SDK, web-search integration, separate OCR service, hosted translation service beyond OpenAI, external analytics service, Composer package set or database server. Hosted account data is stored in private JSON files and photos.

## Developer tools and platform features

| Dependency | Purpose | Status |
| --- | --- | --- |
| Node.js 22.16.0 and npm 11.4.2 on this PC | Installs packages and runs local APIs, builds, tests, release packaging, deployment and backups. | **Active** for development and operations. No Node process runs the hosted PHP app. |
| Node built-ins including `node:test`, assert, crypto, fs, child_process, dns, http, https, net, zlib and streams | Test runner, integrity checks, file operations, subprocesses and local page fetching and decompression. | **Active** as part of Node. |
| PHP CLI 8.2+ (8.4.29 on this PC) | Runs the local hosted preview and PHP integration tests. | **Conditional**. PHP tests can skip if unavailable. [Preview helper](tests/helpers/hosted-server.js#L17) |
| OpenSSH `sftp` and `ssh-keygen` | Uploads releases, manages backups, generates deployment keys and inspects host fingerprints. | **Active** for publishing and setup. [SFTP client](deploy/sftp.mjs) |
| Windows `whoami.exe`, `icacls.exe` and `clip.exe` | Identifies the current account, restricts setup directory permissions and copies the admin password on explicit request. | **Conditional** on Windows setup and `admin:copy`. [Setup](deploy/sftp.mjs) and [commands](deploy/run.mjs) |
| Browser DOM, CSS, ES modules, Fetch, AbortController, Intl, Web Crypto, structuredClone, cookies and Web Storage | Renders the interface, formats dates and units, communicates with the server, identifies records and retains settings and pending changes. | **Active** native browser capabilities. |
| Browser IndexedDB | Stores recipe photos for the standalone cookbook. Hosted photos are served by the account API. | **Active** in the standalone app. [Media storage](frontend/media.js#L8) |
| Browser image decoding, Canvas, Blob, file inputs and paste events | Imports, resizes and encodes recipe images and handles pasted text or screenshots. | **Conditional** on editing and importing. [Media](frontend/media.js#L108) and [importer](frontend/importer.js) |
| Web app manifest and Apple touch icons | Support home-screen installation and launch. | **Active** static assets. [Manifest](frontend/public/manifest.webmanifest) |
| Seven local retailer logos | Identifies REWE, dm, EDEKA, Feneberg, Maxi, Super C and IGA. | **Active** assets. [Attribution](frontend/assets/stores/README.md). No retailer APIs or live image requests. |

The browser interface uses plain JavaScript, HTML, CSS and SVG. Diagram drawing, unit conversion, shopping lists and statistics are implemented in the project. The two [empty-state illustrations](frontend/assets/illustrations.md) are pre-generated local images.

## Indirect npm dependencies

### Installed on this PC

These 19 packages arrive through the six direct dependencies. Build tool entries support an active toolchain. Some helpers run only for particular inputs or settings.

| Package | Parent | Purpose | Status |
| --- | --- | --- | --- |
| `@oxc-project/types` 0.164.0 | Rolldown | Syntax tree type declarations for Oxc. | Tooling types |
| `@rolldown/binding-win32-x64-msvc` 1.6.0 | Rolldown | Windows x64 native bundler. | Active on this PC |
| `@rolldown/pluginutils` 1.1.2 | Rolldown | Plugin filters and matching helpers. | Build tool |
| `collapse-white-space` 2.1.0 | trigram-utils | Normalizes whitespace for language detection. | Active in browser |
| `detect-libc` 2.1.2 | Lightning CSS | Distinguishes Linux C libraries to select the right native binary. | Conditional on platform |
| `fdir` 6.5.0 | tinyglobby | Walks directories for file discovery. | Build tool |
| `lightningcss` 1.33.0 | Vite | Processes and minifies CSS. | Build tool |
| `lightningcss-win32-x64-msvc` 1.33.0 | Lightning CSS | Windows x64 native CSS processor. | Active on this PC |
| `n-gram` 2.0.2 | trigram-utils | Generates sequences of characters for language detection. | Active in browser |
| `nanoid` 3.3.20 | PostCSS | Generates identifiers for CSS inputs without a filename. | Build tool |
| `napi-windows-process-start-time` 0.1.0 | Vite | Reads Windows process start times. | Optional Windows helper |
| `entities` 9.0.0 | parse5 | Decodes character references in imported HTML. | Active in local imports |
| `picocolors` 1.1.1 | PostCSS | Formats terminal messages with colors. | Build tool |
| `picomatch` 4.0.7 | Vite and tinyglobby | Matches file paths against patterns. | Build tool |
| `postcss` 8.5.35 | Vite | Parses CSS and runs CSS transformations. | Build tool |
| `rolldown` 1.6.0 | Vite | Bundles JavaScript and removes unreachable code. | Build tool |
| `source-map-js` 1.3.0 | PostCSS | Reads and creates mappings between generated and original CSS. | Build tool |
| `tinyglobby` 0.2.17 | Vite | Discovers source files using glob patterns. | Build tool |
| `trigram-utils` 2.0.1 | franc-min | Counts and ranks character trigrams for language detection. | Active in browser |

### Other platform targets

All 26 entries below are **conditional and absent on this PC**. npm keeps them in the lockfile so the same project can be installed on other systems.

| Package family | Purpose | Locked packages for other targets |
| --- | --- | --- |
| Rolldown · 1.6.0 | Platform or WebAssembly binding for the JavaScript bundler. | `@rolldown/binding-android-arm-eabi`, `@rolldown/binding-android-arm64`, `@rolldown/binding-darwin-arm64`, `@rolldown/binding-darwin-x64`, `@rolldown/binding-freebsd-x64`, `@rolldown/binding-linux-arm-gnueabihf`, `@rolldown/binding-linux-arm64-gnu`, `@rolldown/binding-linux-arm64-musl`, `@rolldown/binding-linux-ppc64-gnu`, `@rolldown/binding-linux-s390x-gnu`, `@rolldown/binding-linux-x64-gnu`, `@rolldown/binding-linux-x64-musl`, `@rolldown/binding-openharmony-arm64`, `@rolldown/binding-wasm32-wasi`, `@rolldown/binding-win32-arm64-msvc` |
| Lightning CSS · 1.33.0 | Platform binding for CSS processing. | `lightningcss-android-arm64`, `lightningcss-darwin-arm64`, `lightningcss-darwin-x64`, `lightningcss-freebsd-x64`, `lightningcss-linux-arm-gnueabihf`, `lightningcss-linux-arm64-gnu`, `lightningcss-linux-arm64-musl`, `lightningcss-linux-x64-gnu`, `lightningcss-linux-x64-musl`, `lightningcss-win32-arm64-msvc` |
| Vite · 2.3.3 | Native macOS file change events. | `fsevents` |

Optional Vite integrations that are neither installed nor locked, such as Sass and the esbuild peer dependency, are outside the inventory. Missing optional peers do not indicate stale project dependencies.

## Other bundled components

### Libraries bundled inside Vite

Vite's [bundled dependency notices](node_modules/vite/LICENSE.md) list these 98 names. Their status is **part of active tooling**, with individual features used as needed. They come inside Vite and are managed with it. These notices do not add 98 packages to the lockfile or imply every feature runs in this project.

| Purpose within Vite | Bundled components |
| --- | --- |
| Read, trace, convert and generate source maps and resolve references | `@jridgewell/gen-mapping`, `@jridgewell/remapping`, `@jridgewell/sourcemap-codec`, `@jridgewell/trace-mapping`, `@jridgewell/resolve-uri`, `convert-source-map` |
| Resolve aliases and imports, load modules and support plugins | `@rollup/plugin-alias`, `@rollup/plugin-dynamic-import-vars`, `@rollup/pluginutils`, `fresh-import`, `mlly`, `resolve.exports` |
| Parse JavaScript, analyze scopes and transform source text | `es-module-lexer`, `estree-walker`, `is-reference`, `js-tokens`, `magic-string`, `periscopic`, `strip-literal`, `zimmerframe` |
| Parse HTML and character references | `parse5`, `entities` |
| Load CSS configuration, resolve imports and parse selectors and values | `postcss-load-config`, `postcss-import`, `postcss-selector-parser`, `postcss-value-parser`, `cssesc` |
| Scope CSS Modules and generate class names | `generic-names`, `icss-utils`, `loader-utils`, `lodash.camelcase`, `postcss-modules`, `postcss-modules-extract-imports`, `postcss-modules-local-by-default`, `postcss-modules-scope`, `postcss-modules-values`, `string-hash` |
| Discover files, watch changes and identify binary files | `binary-extensions`, `chokidar`, `is-binary-path`, `normalize-path`, `readdirp`, `totalist` |
| Recognize path patterns, expand ranges and match files | `anymatch`, `braces`, `fill-range`, `glob-parent`, `is-extglob`, `is-glob`, `is-number`, `to-regex-range` |
| Handle development server requests, middleware and static files | `@polka/compression`, `connect`, `cors`, `ee-first`, `escape-html`, `finalhandler`, `host-validation-middleware`, `mrmime`, `on-finished`, `sirv`, `statuses`, `unpipe`, `vary` |
| Parse URLs, handle redirects, proxy requests and provide WebSockets | `@polka/url`, `encodeurl`, `follow-redirects`, `http-proxy-3`, `parseurl`, `ufo`, `ws` |
| Read environment settings and detect runtime capabilities | `@voidzero-dev/vite-task-client`, `dotenv-expand`, `lilconfig`, `std-env`, `wasm-feature-detect` |
| Handle commands, background workers, diagnostics and helper processes | `artichokie`, `cac`, `obug`, `picocolors`, `shell-quote`, `tinyexec` |
| Find and launch browsers or editors across operating systems | `bundle-name`, `default-browser`, `default-browser-id`, `define-lazy-prop`, `is-docker`, `is-inside-container`, `is-wsl`, `launch-editor`, `launch-editor-middleware`, `open`, `run-applescript`, `wsl-utils` |
| Provide shared utilities, object merging and deprecation messages | `@vitest/utils`, `object-assign`, `util-deprecate`, `utils-merge` |

## Verification

I traced imports, API calls and tests, checked the installed package tree against the lockfile and inspected both Vite build variants in memory. The only npm libraries contributing executable code to the browser chunks were `franc-min`, `trigram-utils`, `n-gram` and `collapse-white-space`. Both font families appeared in the CSS. Public files were measured separately because Vite copies them even if the application never requests them.

To repeat the package checks on Windows, run `npm.cmd ls --all` and `npm.cmd outdated --all` from the project directory. Recheck the application call sites and both builds after changing translation or packaging.
