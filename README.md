# Reaction Orbitals

A companion site to OpenStax [*Organic Chemistry: A Tenth Edition*](https://openstax.org/details/books/organic-chemistry) (McMurry). Each page follows one textbook reaction through its transition state: the scheme (PNG, SVG and editable `.rsk`), g-xTB structures (XYZ), the IRC energy profile, and molecular orbitals you can click through in 3D. Everything is calculated with the [ReShiki](https://github.com/Ameyanagi/ReShiki) nightly.

The site is also a test bed for ReShiki: problems found while building it are filed on ReShiki's issue tracker with evidence in [ReShiki-evidence](https://github.com/Ameyanagi/ReShiki-evidence).

## Layout

| Path | Contents |
| --- | --- |
| `reactions/<id>/reaction.toml` | Textbook section, bonds formed and broken, charge, scheme SMILES, teaching notes, key orbitals |
| `reactions/<id>/reactant.xyz` | Starting geometry; atom numbers match `form` and `break` |
| `pipeline/build.py` | Runs `reshiki --cli ts` (GFN2-xTB, then `--refine gxtb`; or g-xTB directly with `search = "gxtb"` and an optional mapped `product.xyz`), `calc --task orbitals`, and the MCP `compose`/`file_save` tools |
| `pipeline/drawings.py`, `pipeline/path_orbitals.py` | Mechanism, energy-profile and MO-diagram drawings (`reactions/<id>/drawings.toml`); orbitals sampled along the IRC |
| `site/` | Static site served by GitHub Pages; `site/data/<id>/` is generated |
| `tests/` | Checks that the in-browser orbital evaluator reproduces ReShiki's orthonormal MOs |

## Rebuild the data

Needs a ReShiki build with xTB (the macOS nightly at `/Applications/ReShiki.app`, or set `RESHIKI`).

```sh
uv run pipeline/build.py                 # every reaction
uv run pipeline/build.py <id> --force    # one reaction, rerunning its searches
bun test                                 # orbital evaluator checks
```

Orbital surfaces are not precomputed. Web workers (`site/assets/orbital-worker.js`) evaluate the chosen MO on a grid from ReShiki's basis and coefficients (`site/assets/orbitals.js`, following ReShiki's AO contract), using each path frame's own g-xTB contraction coefficients, and build the isosurface mesh, which three.js draws in ReShiki's orbital style (its figure colours, banded shading and outline). Figures are ReShiki's own SVG/PNG exports; "Zoom drawing" loads the `.rsk` live with the vendored `@ameyanagi/reshiki-headless` package (`site/assets/reshiki/`).

## License

Licensed under either of [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option (`MIT OR Apache-2.0`); see [LICENSE](LICENSE). This covers the site, the pipeline and the generated data. The site links to the OpenStax book and cites its section numbers but copies none of its content. Vendored and CDN libraries keep their own licenses.
