# Checking the ReShiki orbital explorer

The SN2 and Diels–Alder lessons use the orbital coefficients already behind
each plot. A point on the energy curve and a picture can refer to different
steps. The readout names the step used for the orbital. With **Structure only**
in the canonical explorer, each slider position shows its own geometry.

## Matched views

| Lesson and view | Before · three.js | After · ReShiki |
| --- | --- | --- |
| SN2, reactant LUMO | ![Earlier SN2 reactant orbital on bromomethane](lesson-viewer/sn2-r-lumo-before.png) | ![ReShiki shows the acceptor orbital at step 1](lesson-viewer/sn2-r-lumo-after.png) |
| SN2, transition-state HOMO | ![Earlier SN2 transition-state orbital](lesson-viewer/sn2-ts-homo-before.png) | ![ReShiki shows the three-center orbital at step 59](lesson-viewer/sn2-ts-homo-after.png) |
| Diels–Alder, reactant LUMO | ![Earlier Diels–Alder reactant orbital on butadiene](lesson-viewer/da-r-lumo-before.png) | ![ReShiki shows the reactants and their LUMO at step 1](lesson-viewer/da-r-lumo-after.png) |
| Diels–Alder, transition-state HOMO | ![Earlier Diels–Alder transition-state orbital](lesson-viewer/da-ts-homo-before.png) | ![ReShiki shows the transition-state HOMO at step 326](lesson-viewer/da-ts-homo-after.png) |

The old build is `fee6559cb4dd497b80e965b0b861d5174f041751`. The new build
uses `@ameyanagi/reshiki-headless` version `0.18.1-0.web.51395524455`.
Both used the same local lesson data. The screenshots show the viewer and
its readout in Chromium 159 on macOS at 1700 × 1040, light theme, 100% zoom.

1. Open `/reactions/sn2-chloride-bromomethane/` or
   `/reactions/diels-alder-butadiene-ethylene/` and find **Canonical orbitals**.
2. Pick **Surface** and set |ψ| to 0.04 and opacity to 50%. The old explorer
   started at 80%. The new one uses the 50% of the still pictures.
3. Choose the reactant LUMO or the transition-state HOMO. For Diels–Alder
   choose the energy-ordered LUMO or HOMO and the corresponding station.
4. Select **Reset view** and let the full picture finish. The new reset uses
   the rotation from the figure pipeline. The two renderers frame the
   molecule differently. ReShiki draws the bonds it infers from the Molden
   coordinates. The older viewer also drew dashed lines for changing bonds.

## Checking the data and controls

Run `bun test` from the repository root after installing the site dependencies.
The scene tests read back the signed coefficients, contractions, charge
and geometry passed to ReShiki. The playback tests delay the next frame
and check the path in both directions, in a loop, and after cancellation.

For the browser check, build the site and load the generated pages. Verify
that only these two reactions load the ReShiki stage, that their requests
exclude the three.js renderer, and that Claisen still opens its original
explorer. With motion enabled, play once at 1× and repeat. Each of the 32
canonical samples should appear in order. The first pass computes the
surfaces and can take substantially longer than the second. With reduced
motion, playback visits a few stations instead.

Try the **Turn it in 3D** links, mesh view, keyboard rotation, zoom and reset.
Check the 127 SN2 and 390 Diels–Alder steps in **Structure only**. In the
localized explorer, turn one panel and release it to see the others catch
up. The 30 localized samples use their own calculation's geometries.

## Rotation on a 2020 MacBook Air

On an M1 with 16 GB of memory, headless Chromium 159 showed the following
median number of new orbital pictures per second during a drag.

| Lesson | Reactant LUMO | Transition-state HOMO |
| --- | ---: | ---: |
| SN2 | 51.3 | 43.0 |
| Diels–Alder | 29.2 | 34.6 |

The page was 1440 × 1000 with a 1090 × 598 viewer at 1× scale. For each
orbital, wait for the surface to finish and drag from the center three
times, resetting the view between runs. Each drag used 180 pointer moves
over about three seconds. A `MutationObserver` counted new decoded images
in the viewer while the button was down. This measures how often the
picture changed in the page. It excludes initial meshing and does not
measure the display's refresh rate.
