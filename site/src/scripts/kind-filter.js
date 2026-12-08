// The legend's toggle buttons (Badges.astro, filter): show only the items whose data-kinds hold every pressed kind.
// Items are [data-kinds] elements with data-item="page" or "scheme"; a home card's scheme link counts its chapter's
// schemes from data-scheme-kinds ("kinds|kinds|…"). [data-filter-group] containers hide when nothing in them is
// left. The choice lives in ?has=, so it carries along [data-keep-filter] links and survives a reload.
export function kindFilter(root) {
  const bar = root.querySelector(".kind-filter");
  if (!bar) return;
  const buttons = [...bar.querySelectorAll("button[data-kind]")];
  const status = bar.querySelector('[data-el="status"]');
  const clear = bar.querySelector('[data-el="clear"]');
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const contains = (kinds, want) => want.every((k) => kinds.split(" ").includes(k));

  const apply = (want) => {
    for (const b of buttons) b.setAttribute("aria-pressed", String(want.includes(b.dataset.kind)));
    let pages = 0, schemes = 0;
    for (const el of root.querySelectorAll("[data-kinds]")) {
      el.hidden = !contains(el.dataset.kinds, want);
      if (!el.hidden) el.dataset.item === "page" ? pages++ : schemes++;
    }
    for (const more of root.querySelectorAll("[data-scheme-kinds]")) {
      const n = more.dataset.schemeKinds.split("|").filter((k) => contains(k, want)).length;
      more.hidden = n === 0;
      more.querySelector("[data-el=n]").textContent = plural(n, "scheme");
      schemes += n;
    }
    for (const g of root.querySelectorAll("[data-filter-group]")) {
      g.hidden = !g.querySelector("[data-kinds]:not([hidden]), [data-scheme-kinds]:not([hidden])");
    }
    for (const a of root.querySelectorAll(".section-nav a")) a.hidden = !!root.querySelector(a.hash)?.hidden;
    const query = want.length ? `?has=${want.join(",")}` : "";
    for (const a of root.querySelectorAll("a[data-keep-filter]")) a.search = query;
    history.replaceState(history.state, "", location.pathname + query + location.hash);
    clear.hidden = !want.length;
    status.textContent = !want.length ? ""
      : pages + schemes === 0 ? "Nothing has all of these yet."
      : `Showing ${[pages && plural(pages, "calculated page"), schemes && plural(schemes, "scheme")].filter(Boolean).join(" and ")}.`;
  };

  const wanted = () => buttons.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.kind);
  for (const b of buttons) {
    b.addEventListener("click", () => {
      b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"));
      apply(wanted());
    });
  }
  clear.addEventListener("click", () => apply([]));
  const start = (new URLSearchParams(location.search).get("has") ?? "").split(",").filter((k) => buttons.some((b) => b.dataset.kind === k));
  if (start.length) apply(start);
}
