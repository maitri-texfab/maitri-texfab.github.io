# HEIC reader (S-342, 27 Dec 2026)

`heic-worker.js` opens HEIC/HEIF photos in a browser that cannot (Chrome on a computer, most Android). The company app starts
it as a web worker from this site only when such a photo is chosen. It is not changed from the parts below.

## What is inside, and where its source is
| Part | Version | Licence | Source |
|---|---|---|---|
| libheif (HEIF reader) | 1.23.7 (the version string inside this file) | LGPL-3.0 | https://github.com/strukturag/libheif/releases/tag/v1.23.7 |
| libde265 (HEVC decoder) | 1.0.16 (the version string inside this file) | LGPL-3.0 | https://github.com/strukturag/libde265/releases/tag/v1.0.16 |
| heic-to (the build of the two above as plain JavaScript, and its worker) | 1.6.7 | LGPL-3.0 | https://github.com/hoppergee/heic-to (tag v1.6.7); npm `heic-to@1.6.7` |

Copyright in libheif and libde265 is held by struktur AG and their contributors, as stated in those projects' sources.
heic-to's licence notice and the LGPL-3.0 text: `LICENSE` (from the heic-to package). The GNU GPL v3 text that LGPL-3.0
refers to: `COPYING.GPL-3`. You may replace `heic-worker.js` with your own build of these libraries; the app loads it by name.

## How this file was built (27 Dec 2026)
- From npm `heic-to@1.6.7` (tarball sha256 `ed832bff73338b418ea9ea7882787798cd4df15429a649603c4b950e7ba06f11`):
  its `src/worker.js` (sha256 `ef7f9315fc864c9de78d26b54238d21b341cf5f2c64242bf5dced1ce0e89cc19`) and its CSP-safe libheif build
  `src/lib/libheif-without-unsafe-eval.js` (sha256 `75aaf03816c22f8cf40dbcaeb22bee83f2e1c5da4b7417577a7883b296348734`; its first
  line: "Build from libheif 1.23.7 with USE_UNSAFE_EVAL=0 and LIBDE265_VERSION=1.0.16").
- Entry file `vendor-src/heic-worker-entry.js` (maitri-claude repo) = heic-to's `src/worker.js` with one line different: the
  placeholder `LIB_HEIF_PATH` (which heic-to's own build script replaces) is written out as the package path of that libheif build.
- `esbuild vendor-src/heic-worker-entry.js --bundle --minify --target=es2017 --platform=browser --external:fs --external:path --external:crypto --outfile=src/vendor/heic/heic-worker.js` (esbuild 0.24.0).
- Result: 3,222,388 bytes, sha256 `121cf155201a7300a15a6153561b65a5f998a7110c6705cf254ebd42d3ed541b`.

## Security, said plainly
- The page's own security rules (index.html) are not changed; a worker from this site is allowed by `script-src 'self'`.
- **Those rules do not apply inside the worker.** A worker loaded from its own address gets only the rules sent with that file, and
  GitHub Pages sends none. So nothing in the browser stops this file from running built code or connecting elsewhere; what keeps
  it safe is its content: counted at build and by `test/heic.test.js`, it has no `new Function`, `eval(`, `WebAssembly` or
  `importScripts`, and no address of another site. It does contain the standard emscripten loader's `fetch(` and
  `XMLHttpRequest`, for loading a file it never needs here (the library is inside this file). The file is checked by its sha
  above at each publish.
