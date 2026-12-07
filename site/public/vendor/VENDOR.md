# Vendored: @ameyanagi/reshiki-headless

**Pilot, not for merge as is.** The pages load `reshiki-headless-next/` (the folder `src/scripts/dom.js`
names), a local build of ReShiki's `main` with `<reshiki-viewer>` and its `colors` attribute, kept out
of git. Before merging, unpack the first release that ships the viewer as `reshiki-headless-<version>/`,
name that folder in `dom.js`, remove `reshiki-headless-0.17.1/` and the `.gitignore` line, and update the
record below. To try the pilot now, build the package in a ReShiki checkout (`scripts/build_wasm.sh`)
and copy `packages/headless/{src,dist,package.json,README.md}` into `reshiki-headless-next/`.

## 0.17.1 (still in the repository)

`reshiki-headless-0.17.1/` is the unmodified npm package, unpacked. The version is in the folder name so that browsers and the CDN never mix files of two versions; `src/scripts/dom.js` names the folder every script loads.

- Version: 0.17.1 (the `latest` tag on 2026-12-05)
- Source: https://registry.npmjs.org/@ameyanagi/reshiki-headless/-/reshiki-headless-0.17.1.tgz
- Tarball SHA-1: `d2b9603d1844e41bdc72e59bbf159ad8be58e07a`
- Repository: https://github.com/Ameyanagi/ReShiki (`packages/headless`)
- License: MIT OR Apache-2.0 for ReShiki's own code. Third-party code and data
  bundled in the WebAssembly keep their own licenses; the texts are in
  `reshiki-headless/dist/licenses/` and must stay with the files.

A page downloads `src/*.js`, `dist/wasm/reshiki_web.js` and
`dist/wasm/reshiki_web_bg.wasm` (15.8 MB, 6.6 MB gzipped). Keep `src/` and
`dist/` beside each other, and on the page's own origin: rendering runs in a
module worker started from `src/worker.js`.

To update, replace the folder with a newer tarball and change this file:

```sh
curl -sL https://registry.npmjs.org/@ameyanagi/reshiki-headless/-/reshiki-headless-<version>.tgz | tar xz
mv package reshiki-headless-<version>   # and change the folder name in src/scripts/dom.js
```
