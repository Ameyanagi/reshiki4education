// A lesson page (src/pages/lessons/[id].astro): figure menus, the zip, the molecule picker with its 3D orbitals and
// the links into it (a level of the figure or table, a structure under the question: its molecule; a key orbital:
// its molecule and orbital, in 3D), the ΔG/ΔE switch, and the prediction that holds back the numbers.
import { dataUrl } from "./chem.js";
import { figures } from "./figures.js";
import { speciesPicker } from "./species-picker.js";

const root = document.getElementById("page");
figures(root);
const select = document.getElementById("exploreSelect");
const pick = speciesPicker(root, document.getElementById("explore"), (key, name) => dataUrl("lessons", `species/${key}/${name}`), (key) => {
  if (select) select.value = key;
});
select?.addEventListener("change", () => pick?.(select.value));

const go = (el) => {
  pick?.(el.dataset.pick, el.dataset.orbital);
  const to = el.dataset.go === "orbital" ? "explore" : "molTitle";
  document.getElementById(to)?.scrollIntoView({ behavior: "smooth", block: "start" });
};
for (const el of root.querySelectorAll("[data-pick]")) {
  el.addEventListener("click", () => go(el));
  if (el.tagName !== "BUTTON") el.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); go(el); } });
}

// ΔG or ΔE in Figure 1.
for (const b of root.querySelectorAll("[data-metric-pick]")) {
  b.addEventListener("click", () => {
    root.querySelectorAll("[data-metric-pick]").forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
    root.querySelectorAll("#figure-1 [data-metric]").forEach((f) => { f.hidden = f.dataset.metric !== b.dataset.metricPick; });
  });
}

// Predict first: the figure and the answer wait for a guess (or "just show"); without the script they show at once.
const predict = document.getElementById("predict");
if (predict) {
  root.classList.add("predicting");
  const result = predict.querySelector(".predict-result");
  const reveal = () => root.classList.remove("predicting");
  for (const b of predict.querySelectorAll("[data-choice]")) {
    b.addEventListener("click", () => {
      const right = b.dataset.choice === predict.dataset.winner;
      predict.querySelectorAll("[data-choice]").forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
      result.hidden = false;
      result.textContent = right
        ? `Yes: the book’s answer is ${predict.dataset.winner}. The numbers below show by how much, and why.`
        : `The book’s answer is ${predict.dataset.winner}. The numbers below show why.`;
      reveal();
    });
  }
  predict.querySelector("[data-el=skip]").addEventListener("click", reveal);
}
