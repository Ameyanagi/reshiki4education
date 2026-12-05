// The 3D view: a ball-and-stick model with the two phases of one orbital, drawn with 3Dmol.js.
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const points = (flat) => {
  const out = new Array(flat.length / 3);
  for (let i = 0; i < out.length; i++) out[i] = { x: flat[3 * i], y: flat[3 * i + 1], z: flat[3 * i + 2] };
  return out;
};

export function createStage(element) {
  const viewer = $3Dmol.createViewer(element, { backgroundAlpha: 0, antialias: true });
  viewer.setViewStyle({ style: "outline", color: "black", width: 0.035 });
  let bondShapes = [], surfaceShapes = [], surface = null;
  new ResizeObserver(() => { viewer.resize(); viewer.render(); }).observe(element);

  function drawSurface() {
    surfaceShapes.forEach((s) => viewer.removeShape(s));
    surfaceShapes = [];
    if (!surface) return;
    for (const [part, color] of [[surface.pos, css("--phase-pos")], [surface.neg, css("--phase-neg")]]) {
      if (!part.faces.length) continue;
      surfaceShapes.push(viewer.addCustom({
        vertexArr: points(part.vertices), normalArr: points(part.normals), faceArr: Array.from(part.faces),
        color, opacity: 0.94,
      }));
    }
  }

  return {
    viewer,
    // atoms: [{ el, xyz }]; partial: atom index pairs to dash while they are too far apart for a stick.
    setAtoms(atoms, partial = []) {
      viewer.removeAllModels();
      const model = viewer.addModel(`${atoms.length}\n\n` + atoms.map((a) => `${a.el} ${a.xyz.join(" ")}`).join("\n"), "xyz");
      viewer.setStyle({}, { stick: { radius: 0.12, colorscheme: "Jmol" }, sphere: { scale: 0.23, colorscheme: "Jmol" } });
      bondShapes.forEach((s) => viewer.removeShape(s));
      bondShapes = [];
      const bonded = model.selectedAtoms({});
      for (const [a, b] of partial) {
        if (bonded[a]?.bonds.includes(b)) continue;
        const [p, q] = [atoms[a].xyz, atoms[b].xyz];
        if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 3.4) continue;
        bondShapes.push(viewer.addCylinder({
          start: { x: p[0], y: p[1], z: p[2] }, end: { x: q[0], y: q[1], z: q[2] },
          radius: 0.05, dashed: true, dashLength: 0.18, gapLength: 0.14, fromCap: 1, toCap: 1, color: css("--bond-partial"),
        }));
      }
    },
    setSurface(mesh) {
      if (mesh === surface) return;
      surface = mesh;
      drawSurface();
    },
    // Frame the molecule and turn it so the two farthest-apart reacting atoms run left to right.
    fit(atoms, reacting = []) {
      // Frame the atoms plus room for orbital lobes, which reach about 2 Å beyond the nuclei.
      const reach = 2;
      const halo = atoms.flatMap((a) => [0, 1, 2].flatMap((k) => [-reach, reach].map((d) => a.xyz.map((v, j) => (j === k ? v + d : v)))));
      const ghost = viewer.addModel(`${halo.length}\n\n` + halo.map((p) => `He ${p.join(" ")}`).join("\n"), "xyz");
      viewer.zoomTo();
      viewer.removeModel(ghost);
      viewer.zoom(1.15);
      let best = null, far = 0;
      for (const a of reacting) for (const b of reacting) {
        const v = [0, 1, 2].map((k) => atoms[b].xyz[k] - atoms[a].xyz[k]);
        const d = Math.hypot(...v);
        if (d > far) { far = d; best = v.map((c) => c / d); }
      }
      if (!best) return;
      const s = Math.hypot(best[2], best[1]); // |best × x̂|
      if (s > 1e-6) viewer.rotate((Math.atan2(s, best[0]) * 180) / Math.PI, { x: 0, y: best[2] / s, z: -best[1] / s });
      viewer.rotate(-14, "x");
    },
    retheme: drawSurface,
    render: () => viewer.render(),
  };
}
