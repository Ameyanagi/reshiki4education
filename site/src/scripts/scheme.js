// A scheme page (src/pages/schemes/[id].astro): figure menus, the zip, and the molecule picker, which shows the
// chosen molecule's details and its orbitals in the 3D view.
import { dataUrl } from "./chem.js";
import { figures } from "./figures.js";
import { speciesPicker } from "./species-picker.js";

const root = document.getElementById("page");
figures(root);
speciesPicker(root, document.getElementById("explore"), (key, name) => dataUrl("species", `${key}/${name}`));
