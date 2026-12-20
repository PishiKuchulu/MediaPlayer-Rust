export interface ContextMenuItem {
  label?: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  divider?: boolean;
  onClick?: () => void;
}

let menuEl: HTMLElement | null = null;

function ensureMenuEl(): HTMLElement {
  if (menuEl) return menuEl;
  const el = document.createElement("div");
  el.id = "fluent-context-menu";
  el.className = "context-menu hidden";
  el.setAttribute("role", "menu");
  document.body.appendChild(el);

  document.addEventListener("click", () => hideContextMenu());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideContextMenu();
  });
  window.addEventListener("resize", () => hideContextMenu());
  menuEl = el;
  return el;
}

export function hideContextMenu(): void {
  if (menuEl) {
    menuEl.classList.add("hidden");
    menuEl.innerHTML = "";
  }
}

export function showContextMenu(x: number, y: number, items: ContextMenuItem[]): void {
  const el = ensureMenuEl();
  el.innerHTML = "";

  for (const item of items) {
    if (item.divider) {
      const div = document.createElement("div");
      div.className = "ctx-divider";
      el.appendChild(div);
      continue;
    }
    const btn = document.createElement("button");
    btn.className = `ctx-item${item.danger ? " danger" : ""}`;
    btn.setAttribute("role", "menuitem");
    btn.disabled = Boolean(item.disabled);

    const labelSpan = document.createElement("span");
    labelSpan.textContent = item.label || "";
    btn.appendChild(labelSpan);

    if (item.shortcut) {
      const scSpan = document.createElement("span");
      scSpan.className = "ctx-shortcut";
      scSpan.textContent = item.shortcut;
      btn.appendChild(scSpan);
    }

    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      hideContextMenu();
      if (!item.disabled && item.onClick) item.onClick();
    });
    el.appendChild(btn);
  }

  el.classList.remove("hidden");
  // Clamp within viewport so context menu never clips off-screen
  const rect = el.getBoundingClientRect();
  const maxX = Math.max(8, window.innerWidth - rect.width - 8);
  const maxY = Math.max(8, window.innerHeight - rect.height - 8);
  el.style.left = `${Math.min(x, maxX)}px`;
  el.style.top = `${Math.min(y, maxY)}px`;

  const firstBtn = el.querySelector<HTMLButtonElement>("button:not(:disabled)");
  firstBtn?.focus();
}
