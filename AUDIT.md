# ReShiki 0.18.0 content audit

On 13 December 2026 the public sitemap contained 352 pages. The review covered the home page, 28 chapter indexes, 80 lessons, 207 problem schemes, 20 reaction paths, 12 molecules, three conformations and the SN1/SN2 comparison. The textbook reference was the OpenStax tenth edition of John McMurry’s *Organic Chemistry*. The review checked references and chemical reasoning. A matching problem number does not certify an answer as an official solution.

## Corrections

- **Interpretation.** The comparison of SN1 and SN2 distinguishes ion separation energies from activation barriers. Reaction pages distinguish the sampled IRC ends, optimized endpoints and any lower-energy product conformers. A failed saddle search cannot establish a barrierless process.
- **Structures and labels.** Corrections include phenyl positions in the E2 exercise, the stereochemical outcome of dichlorocarbene addition, pyridine orbital assignments, radical substitution and acid/base rankings. Formulas carry one charge and distinguish D from H. The benzene exchange scheme omits the isotope reservoir, so it has no reported ΔE.
- **Thermochemistry.** The text distinguishes 1 atm gas data from the 1 M solute and 55.5 M water conventions. Acetate, dichloroacetate, tosylate and styrene were reoptimized from displaced geometries. Six lessons use the revised values. Very soft modes can change a harmonic free energy by about 0.1 kcal/mol on a fresh optimization of these structures.
- **Learning aids.** Prediction feedback no longer promises agreement with the model. The two orbital-only lessons have no reaction energy badge or artificial energy sketch. Electrostatic maps share a scale and distinguish ground-state potential from evidence for product selectivity.

## Checks and limits

| Check | Result |
| --- | --- |
| Canonical orbitals and single-point energy at saved XYZs | 904 matched in 0.18.0, including 60 reaction endpoint and transition-state structures |
| Lesson Hessians at saved geometries | 443 checked, no imaginary frequencies after the four refinements |
| Published ΔG and ΔE | All 560 levels checked against the stored molecular data, including the choice of reference |
| IBO-style localization | 842 of 844 single structures converged. See [ReShiki #1729](https://github.com/Ameyanagi/ReShiki/issues/1729) for the two ions with canonical orbitals only |
| Rendering | All 3,183 ReShiki files rendered with the 0.18.0 headless package. All 60 reaction MO diagrams passed a check of level heights against the numeric eV scale |
| ESP | 12 neutral molecules across eight lessons, with one shared range |

The single-point check does not repeat transition-state searches, reaction paths or constrained scans. Their original versions remain in the manifests. Scheme optimizations were checked for connectivity and specified stereochemistry. They have no systematic frequency verification. Energies from different solvent models or different stoichiometries should not be compared directly.

Run `uv run pipeline/lessons.py --check` for input validation and `bun test` for the data and orbital regression checks. The [rebuild instructions](README.md#rebuild-the-data) cover geometry, wavefunction and figure generation.
