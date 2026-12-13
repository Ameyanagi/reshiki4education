// One small menu per figure: a button in the figure's corner and the same items on right-click.
// items: [{ label, href, download }] for a file, or [{ label, run }] for an action.
let open = null;

function close() {
  if (!open) return;
  open.menu.remove();
  open.button?.setAttribute("aria-expanded", "false");
  open = null;
}
addEventListener("pointerdown", (e) => { if (open && !open.menu.contains(e.target) && !open.button?.contains(e.target)) close(); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && open) { open.button?.focus(); close(); } });
addEventListener("scroll", close, { passive: true });
addEventListener("resize", close);

function show(items, button, x, y) {
  close();
  const menu = document.createElement("div");
  menu.className = "fig-menu";
  menu.setAttribute("role", "menu");
  for (const item of items()) {
    const el = document.createElement(item.href ? "a" : "button");
    if (el instanceof HTMLAnchorElement) { el.href = item.href; el.download = item.download ?? ""; } else el.type = "button";
    el.setAttribute("role", "menuitem");
    el.textContent = item.label;
    el.addEventListener("click", () => { close(); item.run?.(); });
    menu.append(el);
  }
  menu.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...menu.children], at = all.indexOf(document.activeElement);
    all[(at + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].focus();
  });
  document.body.append(menu);
  // Keep the menu inside the window.
  const { width, height } = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`;
  button?.setAttribute("aria-expanded", "true");
  open = { menu, button };
  menu.firstElementChild?.focus({ preventScroll: true });
}

// Adds the corner button to `frame` and the right-click menu on it. `items` is called on opening.
export function figureMenu(frame, items, label) {
  frame.classList.add("fig-frame");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "fig-menu-button";
  button.setAttribute("aria-label", `Download or zoom: ${label}`);
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  button.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v8M4.5 7 8 10.5 11.5 7M3 13.5h10"/></svg>`;
  button.addEventListener("click", () => {
    if (open?.button === button) return close();
    const r = button.getBoundingClientRect();
    show(items, button, r.right - 180, r.bottom + 4);
  });
  frame.append(button);
  frame.addEventListener("contextmenu", (e) => {
    if (e.target.closest("video, .fig-menu-button")) return; // a video keeps the browser's own menu
    e.preventDefault();
    show(items, null, e.clientX, e.clientY);
  });
}

export function saveBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
