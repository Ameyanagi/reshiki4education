// What a page or a scheme contains, shown as small icons (Badges.astro) so a list can be read at a glance.
import { lessons, schemeCalc, species, type Example } from "./data";
import type { Listed } from "./chapters";

export const KINDS = {
  compare: { label: "Comparison", long: "Competing products or paths compared, calculated" },
  scheme: { label: "Scheme", long: "Reaction scheme, drawn by ReShiki" },
  mechanism: { label: "Mechanism", long: "Curved-arrow mechanism" },
  path: { label: "Energy profile", long: "Transition state and energy profile, calculated" },
  orbitals: { label: "Orbitals", long: "Molecular orbitals in 3D, calculated" },
  energy: { label: "ΔE", long: "Electronic energy difference" },
} as const;
export type Kind = keyof typeof KINDS;

export const kindsOf = (item: Listed): Kind[] =>
  !("kind" in item) ? ["scheme", "energy", ...(item.mechanism ? ["mechanism" as const] : []), "path", "orbitals"]
    : item.kind === "molecule" ? ["orbitals"]
    : item.kind === "lesson" ? ["compare", ...(item.energies === false ? [] : ["energy" as const]), "orbitals"]
    : item.kind === "comparison" ? ["compare", "path", "energy"] : ["path", "energy"];

export const schemeKinds = (e: Example): Kind[] => {
  const calc = schemeCalc(e.id);
  const calculated = calc && [...calc.reactants, ...calc.products].some((k) => species[k]);
  return [...(lessonsOf(e.id).length ? ["compare" as const] : []), "scheme", ...(calculated ? ["orbitals" as const] : []), ...(calc?.reaction_kcal != null ? ["energy" as const] : [])];
};
// The lessons that explain a scheme.
export const lessonsOf = (scheme: string) => lessons.filter((l) => l.schemes?.includes(scheme));
