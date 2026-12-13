# Site data

The files in `site/public/data/` are served at `/data/`. They include earlier ReShiki searches and 0.18.0 orbital calculations. Rebuild reactions by `uv run pipeline/build.py` from `reactions/<id>/`, molecules and conformations by `uv run pipeline/molecules.py` from `molecules/<id>/` and `conformations/<id>/` (both scripts rewrite `index.json`). Do not edit by hand.

Orbital pictures are drawn by ReShiki's headless scene (`@ameyanagi/reshiki-headless`, the desktop's mesher and renderer) from Molden files of the same g-xTB orbitals: `RESHIKI_HEADLESS=<package>/src/index.js bun pipeline/orbital_pictures.ts [id ...]`. The build runs it for each reaction; `pipeline/molecule_pictures.ts` does the same for a molecule's key orbitals.

- `index.json`: one entry per built page, in `order`: `id`, `title`, `chapter`, `section`, `section_title`, `level`; `barrier_kcal` for a reaction, `kind` (`molecule` or `conformation`) for the others.
- `<id>/manifest.json`: everything the page needs (below; reactions first, then [molecules](#molecule-manifestjson) and [conformations](#conformation-manifestjson)).
- `<id>/…`: the files the manifest names.

Atom and orbital indices are zero-based everywhere. Atom order is that of `reactions/<id>/reactant.xyz` (`molecules/<id>/input.xyz`, `conformations/<id>/input.xyz`).

## manifest.json

| Field | Meaning |
| --- | --- |
| `id`, `title`, `order` | Reaction id (folder name), page title, position in the index |
| `chapter`, `section`, `section_title`, `openstax` | McMurry chapter and section, and the OpenStax page slug |
| `also` | Other sections that cover the reaction: `[{section, title, openstax}]` |
| `summary`, `look_for`, `gas_phase_note` | Teaching text from `reaction.toml`; `gas_phase_note` may be `null` |
| `charge` | Total charge |
| `changing_bonds` | `[[a, b]]` atom pairs: bonds that form, then bonds that break |
| `reacting_atoms` | Atoms in any changing bond |
| `key_orbitals` | `[{geometry, orbital, caption}]`; `geometry` is `reactant`, `ts` or `product`, `orbital` is `HOMO`, `HOMO−1`, `LUMO+1`, … at that geometry |
| `level` | Method, e.g. `g-xTB, gas phase` or `g-xTB, water (ALPB)` |
| `solvent` | Implicit solvent of the search, orbitals and localized orbitals (`water`), or absent for the gas phase |
| `energies_kcal` | `{reactant, ts, product}` relative to the reactant, kcal/mol |
| `barrier_kcal` | `{forward, reverse}` |
| `imaginary_cm1` | The TS's imaginary frequency (negative) |
| `irc_kcal` | Energy of every frame of `irc.xyz`, relative to the reactant |
| `reshiki_version`, `engine`, `commands` | Provenance; `commands` are the `reshiki --cli ts` lines |
| `mechanism` | `{svg, png, rsk}`: the curved-arrow mechanism drawing, or `null` if the reaction has none |
| `structures` | `{reactant, ts, product}` → SVG file of that panel of the mechanism, or `null` |
| `names` | `{reactant: [...], product: [...]}`: ReShiki's systematic names of the scheme's species, in scheme order |
| `product_lowest` | `{kcal, xyz, name, path_end_name, source}` or absent: the lowest product form found by `pipeline/conformers.py` (g-xTB minima, same bonds as the path's product) among `reactions/<id>/product.xyz` and `reactions/<id>/conformers/product-*.xyz`; `kcal` is relative to the reactant. `energies_kcal` and `barrier_kcal` stay those of the path's own ends; the page uses `product_lowest` for the reaction energy and keeps the reverse barrier relative to the optimized endpoint of the path. `name` and `path_end_name` come from `reaction.toml`'s `[product_forms]`. No conformer search is run, so it is the lowest of those candidates only |
| `path_orbitals` | File name of the orbitals along the path |
| `ibo_path` | File name of the localized orbitals along the path (`ibo-path.json`) |
| `figures.profile` | `{svg, png, rsk}`: energy profile |
| `figures.mo` | `{reactant, ts, product}` → `{svg, png, rsk}`: MO level diagram, HOMO−3 to LUMO+2, including boundary degeneracies |
| `figures.orbitals` | `[{geometry, orbital, caption, png, svg}]`: the key orbitals of `reaction.toml` at their geometries, surface at \|ψ\| = 0.04 |
| `figures.ibo` | `{pictures: [{caption, png, svg}]}`: the localized orbitals that move at least 0.1 e (up to three; at least one) at the reactant, TS and product, in the 3D view's colours |
| `files` | Files offered for download |

## Files

| File | Format |
| --- | --- |
| `scheme.*`, `mechanism.*`, `<geometry>-2d.svg` | ReShiki drawings from `reactions/<id>/drawings.toml`. `.rsk` opens in ReShiki, and `mechanism.rsk` carries one reaction record (reactants → products on the first arrow; the bracketed TS has no role), with TS partial bonds stored as dative bonds drawn dashed. Where reactant and product are the same compound (Cope, [1,5]-H shift), scheme and mechanism carry reaction atom-map numbers, not printed (`atom_labels.maps` is off); SVG text is outlined; PNG is 1200 dpi |
| `profile.*` | ReShiki's energy profile figure: R, TS‡ and P levels in kcal/mol, the IRC curve, and a 3D model at each level with forming (green) and breaking (red) bonds marked at the TS |
| `mo-<geometry>.*` | ReShiki's MO diagram figure. The 0.18.0 export places levels on a numeric eV axis and offsets labels to avoid overlap |
| `input.xyz` | Starting geometry given to the TS search |
| `reactant.xyz`, `ts.xyz`, `product.xyz` | Optimised endpoints and the verified TS, Å |
| `irc.xyz` | The reaction path, reactant to product; each comment line has `E=<hartree>` |
| `orbitals-<geometry>.json` | g-xTB orbitals at one geometry (below) |
| `path-orbitals.json` | g-xTB orbitals on about 30 path frames, followed between frames (below) |

## Molecule manifest.json

One molecule at its g-xTB minimum (`calculate --task opt+freq`), with `kind: "molecule"`. Shared with reactions: `id`, `title`, `order`, `chapter`, `section`, `section_title`, `openstax`, `also`, `summary`, `look_for`, `level`, `reshiki_version`, `engine`, `commands`, `files`.

| Field | Meaning |
| --- | --- |
| `energy_hartree`, `dipole_debye`, `charges`, `homo_lumo_gap_ev`, `lowest_frequency_cm1` | From the optimization; all frequencies are real |
| `dipole_book`, `show_charges` | The book's dipole moment (D) and the atoms whose partial charges the page lists, when `molecule.toml` gives them |
| `featured` | The orbital the home page shows for the molecule, when it is not the HOMO |
| `charge`, `unpaired` | An ion's charge and a radical's unpaired electrons (`--charge`, `--uhf`), present only when not zero. An ion's page gives its charge instead of its dipole moment (which depends on the origin); for a radical, `orbitals.json` holds the α-spin orbitals (occupations of 1) and the page leaves out the gap, which `calculate` takes across both spins |
| `geometry` | `[{name, atoms, value, unit, book?}]`: bond lengths (pm) and angles (°) of the minimum, with the book's value where it gives one |
| `key_orbitals` | `[{orbital, index, caption, energy_ev, degenerate, pi?, nodes?, atom_shares, p_coefficients?}]`: the pictured orbitals. `degenerate` counts orbitals within 0.02 eV; `pi` and `nodes` (sign changes of the p coefficients along the π atoms) are checked by the build against `molecule.toml` |
| `pi_character` | Per orbital, its weight in p functions across the molecular plane (or perpendicular to a linear molecule's axis): about 1 for π, 0 for σ; `null` for a molecule with no plane |
| `view` | `[w, x, y, z]`: the rotation of the pictures and the 3D view's start: left to right along the farthest-apart heavy atoms, or `molecule.toml`'s `view_axis` (from the centre of one atom list to the centre of another), the plane seen from `tilt` degrees above (default 25) |
| `orbitals` | `orbitals.json`, in the format of `orbitals-<geometry>.json` below |
| `figures.orbitals` | `[{orbital, caption, svg, png, aspect}]`: the key orbitals drawn by ReShiki's headless scene, surface at \|ψ\| = 0.04 |

Files: `input.xyz` (start), `structure.xyz` (minimum), `orbitals.json`, `orbital-<label>.svg/.png`.

## Conformation manifest.json

A conformational change, with `kind: "conformation"`: a relaxed scan of one dihedral angle (each point a g-xTB optimization with the four atoms held, `--fix`), or transition-state paths joined end to end. Shared fields as for molecules.

| Field | Meaning |
| --- | --- |
| `coordinate` | `{label, unit, atoms?, names?}`: `unit` is `°` for a scan (then `atoms` are the dihedral's four atoms and `names` their element + 1-based number), `""` for a path of IRC steps |
| `x`, `kcal` | Per structure of `frames`: the angle (or step) and the energy relative to the lowest minimum |
| `frames` | `scan.xyz`: the structures in order, each comment `E=<hartree>` (and `dihedral=<°>` for a scan). The held atoms do not move, so scan frames share one orientation |
| `minima` | `{id: {name, kcal, xyz, lowest_frequency_cm1, dihedral?}}`: unconstrained g-xTB minima, all frequencies real |
| `transition_states` | `[{name, kcal, xyz, imaginary_cm1, ends_kcal, dihedral?, angles?, scan?}]`: verified transition states from `reshiki --cli ts`. For a scan, `angles` are the two bond angles of the held atoms at the TS and `scan` `{frame, kcal, angles}` is the nearest held structure |
| `points` | `[{name, frame, kcal}]`: named structures of `frames` |
| `book` | `[{label, kj, kcal, compare}]`: the book's numbers; `compare` names the minimum or transition state they are set beside |
| `views` | `{side, newman?}`: `[w, x, y, z]` rotations of the 3D view; `newman` looks down the dihedral's middle bond |

Files: `input.xyz`, `scan.xyz`, the minima's and transition states' XYZ files, and any other starting structure the searches used.

### orbitals-&lt;geometry&gt;.json

```
{ "atoms": [{"el", "xyz": [x, y, z]}],          Å
  "energy_hartree": number,
  "energies_ev": [n_mo], "occupations": [n_mo], "homo": int,
  "shells": [{"atom", "l", "pure", "exp": [per bohr²], "coef": [...]}],
  "coefficients": [[n_ao] per orbital] }
```

Shells follow ReShiki's AO contract (`site/src/scripts/orbitals.js` evaluates them): Cartesian functions when `pure` is false, real spherical when true, in shell order.

### ibo-path.json

Intrinsic bond orbitals (IBOs) along the IRC from `reshiki --cli path-orbitals --coefficients`, converted by `pipeline/ibo_path.py`.

```
{ "source": "...",
  "shells": [{ "atom", "l", "pure", "exp" }],  contraction coefficients are per frame
  "frames": [{ "frame": site IRC index,
               "atoms": [{"el", "xyz"}],       the structure the orbitals were computed on
               "shell_coefficients": [[coef] per shell],
               "coefficients": [[n_ao] per IBO] }],
  "ibos": [{ "name": "π C3=C4 → σ C4–C6",      site atom numbers (1-based)
             "atoms": [...],                   every atom the orbital is assigned to along the path
             "delta_population": electrons the orbital moves (ReShiki's transferred charge),
             "sparkline": [per frame] }] }     ReShiki's population change: 0 at the reactant, ≈1 for a π → σ shift
```

- `path-orbitals` needs the `irc-path.json` of a `ts --out-dir`, so the converter reruns the g-xTB refinement from `ts.xyz`, `reactant.xyz` and `product.xyz` (into `work/<id>/ibo/`). The rerun keeps the atom order and orientation (its TS is checked to 0.01 Å), but its IRC steps differ.
- Each frame's `frame` is the nearest step of the site IRC by aligned RMSD. The TS is pinned to the site's TS; on each side, keep the longest strictly increasing mapping and drop conflicting samples (ties favour smaller total squared RMSD). At least three samples must survive on each side. Draw a frame's own `atoms` with its orbitals, not `irc.xyz`.
- `atoms` are 0-based. Coefficients are phase-aligned along the path by ReShiki. `ibos` are in ReShiki's rank order (electrons moved).

### path-orbitals.json

```
{ "frames": [irc index per sampled frame],     ascending; first, TS and last frames are always included,
                                               and frames are about four times denser near the TS
  "atoms": [[{"el", "xyz"}] per frame],
  "shells": [...],                             as above, with the first frame's contraction coefficients
  "shell_coefficients": [[[coef] per shell] per frame],
  "homo": int,
  "tracks": [{ "label", "caption",
               "also": [labels of identical tracks merged into this one],
               "anchor": position in frames where the track is defined, or null,
               "indices": [orbital index per frame],
               "overlaps": [|overlap| with the neighbouring frame towards the anchor, per frame],
               "energies_ev": [per frame],
               "coefficients": [[n_ao] per frame] }] }
```

- **Use `shell_coefficients[k]` as each shell's `coef` at frame `k`.** g-xTB's basis (q-vSZP) adapts its contraction to the atomic charges, so it changes along the path; exponents and shell order do not. Drawing every frame with `shells` alone distorts lobe sizes slightly.
- Tracks `HOMO` and `LUMO` are the frontier orbitals by energy order at each frame (`anchor` is `null`). Their character can change abruptly where levels cross: `overlaps` drops towards 0 there.
- Each other track follows one key orbital of the manifest by character. It starts from that orbital at its own geometry's frame (`anchor`) and at each next frame takes the orbital with the largest |overlap|, so `indices` may change along the path. Its `label` is `Reactant LUMO`, `TS HOMO−1`, …; its `caption` is the key orbital's and describes the orbital at the anchor only.
- The overlap of an orbital of one frame with those of the next is c·C⁻¹ (equal to c·S·Cᵀ with the next frame's AO overlap S), which treats the two frames' basis functions as the same. Frames are close enough that the followed orbital's overlap stays above 0.8.
- Coefficients are sign-aligned to the neighbouring frame, so a lobe keeps its colour along a track. Tracks that are the same orbital at every frame are merged: the key orbital with the longest caption is kept and `also` lists the labels it replaces (in the SN2 reaction `TS HOMO` has `also: ["HOMO"]`), so do not assume a track labelled `HOMO` or `LUMO` exists; look in `also` too.
- Coefficients have 5 significant figures.

## sn1-sn2/ (comparison page)

Written by `pipeline/sn1_sn2.py`, not `build.py`, and shown at `/compare/sn1-sn2/`. Cl⁻ + R–Br in implicit water
(g-xTB, ALPB) for R = CH₃ and (CH₃)₃C. `comparison.json` holds every number the page shows, in kcal/mol from
R–Br + Cl⁻ apart (each optimized in water). Per group: `sn1` (`ions`: R⁺ + Br⁻ + Cl⁻ apart; `products`:
R–Cl + Br⁻), and `sn2`. For methyl, `sn2` is the verified one-step path (complex, TS, product complex, `irc`). For
tert-butyl, `sn2` is the failed backside search (`verified: false`). tert-Butyl also has `ion_pair_tests`: R⁺···Br⁻
optimized from C–Br 3.4 Å, bare and with waters on the bromide; both return to R–Br, so at this level ionization
has no saddle. `geometry` gives C–Br, C–Cl and Cl–C–Br of the SN2 structures and the backside saddle.
`profile-*.{svg,png,rsk}` are ReShiki's placed energy profiles.

## `examples/`

Schemes from the book's worked examples and problems, written by `pipeline/examples.py` from `examples/ch<NN>.toml`.
`examples.json` lists every entry as given in the TOML (`id`, `section`, `source`, `title`, `reactants`, `products`,
`conditions`, `note`) plus `chapter`, `section_title`, `openstax`, the file names `svg` and `rsk`, `aspect` (the
drawing's width over height) and `hash` (of the drawn content, so unchanged schemes are not redrawn). `<id>.svg` and
`<id>.rsk` are ReShiki's layout of the scheme from SMILES (MCP `compose`).

## `species/`

Every molecule of the schemes, calculated by `pipeline/species.py`. This pipeline uses RDKit for conformer generation. RDKit
embeds conformers (ETKDG, MMFF) and g-xTB optimizes the lowest three; the lowest that keeps its bonds is kept. Ions
and zwitterions are in water (ALPB), other molecules in the gas phase; a salt is calculated without its counter-ion.
`species.json`: `species` maps a key (a hash of the canonical SMILES) to `smiles`, `input_smiles`, `name` (ReShiki),
`formula`, `charge`, `level`, `energy_hartree`, `homo_ev`, `lumo_ev`, `gap_ev`, `dipole_debye`, `view` and
`commands`; `schemes` maps each scheme id to its `reactants` and `products` keys and, for an isotope-balanced scheme of
uncharged gas-phase molecules, `reaction_kcal` (electronic energies, an estimate). Per key: `input.xyz`,
`structure.xyz`, `orbitals.json` (as a molecule page's), `structure.svg` (2D), `mo.rsk`/`mo.svg` (ReShiki's MO
diagram, text kept as text), and `structure.rsk`/`input.rsk` (below).

## `lessons/`

Lessons, calculated by `pipeline/lessons.py` from `lessons/<id>/lesson.toml`. `index.json` lists each lesson's `id`,
`title`, `chapter`, `section`, `section_title`, `openstax` and `order`. Per lesson, `<id>/lesson.json` is the spec
(`question`, `book`, `answer`, `takeaway`, `predict`, `winner`, `check`, `limits`, `stages`, `energies`, `metric` (the energy Figure 1 opens on: `g`, the default, or `kcal`), `schemes`,
`zero`, `orbitals`) with `level`, `molecules` (name → key), `labels` (name → short name), `failed` (molecules that
could not be calculated) and `paths`: each with `name`, `note`, `levels` (`label`, `molecules`, `keys`, `kcal` (ΔE)
and `g` (ΔG at 298.15 K: solutes at 1 M, water at 55.5 M in a water lesson, 1 atm in the gas phase), from the
lesson's zero, or from the path's first level with `zero = "each"`) and `profile`, the stem of
ReShiki's placed energy profile of that path (`<stem>.rsk/.svg/.png`). `species/<key>/` holds each molecule as
`species/<key>/` does for the schemes, plus `molecule.json` (its numbers, with `gibbs_correction_hartree`,
`imaginary` and `lowest_cm1` from g-xTB frequencies, and optional `tried`, the number of starts requested); the key is the SMILES hash, the level
(`water` or `gas`) and, when the spec sets the unpaired electrons, `-u<n>`. A prescribed XYZ adds `-x<hash>` and can describe a multicomponent structure. A full build uses the largest conformer count requested for a shared molecule. Negative frequencies trigger fresh optimizations from displaced structures.

## Localized orbitals and electrostatic maps

For molecules, lesson structures and scheme species, `orbitals.json` includes the orbital calculation's `reshiki_version`, `unpaired` and either `ibos` or `ibo_warning`. IBO labels and coefficient vectors follow ReShiki's ordering for the displayed spin. Each occupied MO index in `weights` has squared overlaps in `shares` and the indices of its degenerate `partners`. An unrestricted calculation displays the α channel. No decomposition is assigned to virtual MOs.

`lessons/esp/` contains SVG maps of neutral arenes. The density surface is 0.002 e/bohr³ and the potential range is ±0.020 Eₕ/e. The input is the corresponding lesson's optimized XYZ except for anisole, whose starting arene is supplied separately as `esp/anisole.xyz`. Run `pipeline/esp.py` to generate the cubes in temporary storage and render them with the vendored package.

## ReShiki files beside every XYZ

`pipeline/models.py` gives each single-structure XYZ a `.rsk`: ReShiki's 2D drawing with that geometry linked as a
3D model, so the file opens in ReShiki with the structure ready to turn or calculate on. Reactions use their
mechanism's reactant, TS and product drawings (`reactant.rsk`, `ts.rsk`, `product.rsk`, `input.rsk`,
`product-lowest.rsk`); molecules and conformations a drawing from the `smiles` in their TOML. A page's manifest maps
each XYZ to its file in `rsk_of`; a multi-frame XYZ (an IRC or a scan) maps to `profile.rsk`, whose energy profile
holds a 3D model at each level. For conformations, `profile.rsk` follows the path through every minimum and maximum.
Molecule pages also have `mo.rsk`/`mo.svg`.

`pipeline/cdxml.py` writes a ChemDraw copy (`.cdxml`) beside every `.rsk`. CDXML drops 3D models and turns placed
profiles and MO diagrams into lines and text; ReShiki refuses drawings with hidden charge labels (most TS drawings),
which then have no copy.
