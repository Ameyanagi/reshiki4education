// The lesson files keep only the tracks in the chart.
// A one-row Molden scene uses the same AO order and
// per-sample contractions as the static orbital figures.
import { openScene } from "@ameyanagi/reshiki-headless";
import { HARTREE_EV, molden } from "../lib/molden.ts";

const hex = (rgb) => "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");

async function open(path, ibo, charge, atoms, { sample, track, ibo: local, iso }, colors) {
  const f = local == null && path ? null : ibo?.frames[sample];
  if (!f && !path) throw new Error("No orbital data available");
  const t = f ? null : path.tracks[track ?? 0];
  // Keep the sign chosen by the pipeline when it followed the orbital.
  // Localized rows have no canonical energy. Only their shape is used.
  const row = f
    ? { energy: 0, occ: 2, c: f.coefficients[local ?? 0] }
    : { energy: t.energies_ev[sample] / HARTREE_EV, occ: t.indices[sample] <= path.homo ? 2 : 0, c: t.coefficients[sample] };
  const source = molden(atoms, f ? ibo.shells : path.shells, f ? f.shell_coefficients : path.shell_coefficients[sample], [row]);
  // A single row cannot supply the electron count. Both lessons are singlets.
  const scene = await openScene(source + `[Charge]\n${charge}\n[Multiplicity]\n1\n`, "molden");
  if (track != null || local != null) {
    try {
      await scene.showOrbital({ orbital: 0, iso, colors: colors?.map(hex) });
    } catch (error) {
      await scene.close();
      throw error;
    }
  }
  return scene;
}

export function createLessonScenes(path, ibo, charge, panels = 1) {
  // A second pass reuses the meshes. The two lessons have 32 canonical samples
  // and 30 localized samples per panel. Bare IRC frames must not evict them.
  const surfaces = [], structures = [];
  const release = ({ pending }) => pending.then((scene) => scene.close(), () => {});
  return {
    get(atoms, job, colors) {
      // A track's coefficients and basis belong to its sampled geometry.
      // A structure without a surface uses the selected IRC frame.
      if (job.track != null) atoms = path.atoms[job.sample];
      if (job.ibo != null) atoms = ibo.frames[job.sample].atoms;
      const bare = job.track == null && job.ibo == null;
      const recent = bare ? structures : surfaces;
      const limit = bare ? 2 : job.ibo != null ? ibo.frames.length * panels : path.frames.length;
      const key = JSON.stringify([job.sample, job.track, job.ibo, job.iso, colors]);
      const i = recent.findIndex((entry) => entry.atoms === atoms && entry.key === key);
      if (i >= 0) {
        const [hit] = recent.splice(i, 1);
        recent.push(hit);
        return hit.pending;
      }
      const pending = open(path, ibo, charge, atoms, job, colors);
      const entry = { atoms, key, pending };
      recent.push(entry);
      pending.catch(() => {
        const index = recent.indexOf(entry);
        if (index >= 0) recent.splice(index, 1);
      });
      if (recent.length > limit) release(recent.shift());
      return pending;
    },
    close: () => Promise.all([...surfaces.splice(0), ...structures.splice(0)].map(release)),
  };
}
