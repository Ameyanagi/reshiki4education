const list = document.getElementById("list");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

try {
  const reactions = await (await fetch("data/index.json")).json();
  const chapters = Map.groupBy(reactions, (r) => r.chapter);
  list.innerHTML = [...chapters]
    .sort(([a], [b]) => a - b)
    .map(
      ([chapter, items]) => `
      <section class="chapter">
        <h2>Chapter ${chapter}</h2>
        <ul class="reactions">${items
          .sort((a, b) => parseFloat(a.section) - parseFloat(b.section))
          .map(
            (r) => `<li><a href="reaction.html?id=${encodeURIComponent(r.id)}">
              <div><h3>${esc(r.title)}</h3>
              <p>Section ${esc(r.section)}, ${esc(r.section_title)}. Barrier ${r.barrier_kcal.forward.toFixed(1)} kcal/mol (${esc(r.level)}).</p></div>
              <img src="data/${encodeURIComponent(r.id)}/scheme.svg" alt="">
            </a></li>`,
          )
          .join("")}</ul>
      </section>`,
    )
    .join("");
} catch (err) {
  list.innerHTML = `<p>The reaction list did not load (${esc(err.message)}). Reload the page; if it keeps failing, report it on GitHub.</p>`;
}
