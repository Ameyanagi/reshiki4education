# Vendored: @ameyanagi/reshiki-headless 0.18.0

`reshiki-headless-0.18.0/` is the unmodified npm package, unpacked. The version is in the folder name so that browsers and the CDN never mix files of two versions; `src/scripts/embed.js` names the same folder.

- Version: 0.18.0 (the `latest` tag on 2026-12-13)
- Source: https://registry.npmjs.org/@ameyanagi/reshiki-headless/-/reshiki-headless-0.18.0.tgz
- Tarball SHA-1: `cdde94d9b7d1db0b27d28223ac11b4538def9f73`
- Repository: https://github.com/Ameyanagi/ReShiki (`packages/headless`)
- License: MIT OR Apache-2.0 for ReShiki's own code. Third-party code and data
  bundled in the WebAssembly keep their own licenses; the texts are in
  `reshiki-headless/dist/licenses/` and must stay with the files.

A page downloads `src/*.js`, `dist/wasm/reshiki_web.js` and
`dist/wasm/reshiki_web_bg.wasm`. Keep `src/` and
`dist/` beside each other, and on the page's own origin: rendering runs in a
module worker started from `src/worker.js`.

To update, replace the folder with a newer tarball and change this file:

```sh
curl -sL https://registry.npmjs.org/@ameyanagi/reshiki-headless/-/reshiki-headless-<version>.tgz | tar xz
mv package reshiki-headless-<version>   # also update src/scripts/embed.js, pipeline/scene.ts and pipeline/esp.ts
```
