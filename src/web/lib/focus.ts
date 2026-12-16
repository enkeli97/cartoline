const SELECTOR = [
  "a[href]", "area[href]", "button", "input:not([type=hidden])", "select", "textarea", "iframe", "audio[controls]",
  "video[controls]", "[contenteditable]:not([contenteditable=false])", "[tabindex]",
].join(",");

/** Keyboard-reachable elements inside `root`, in DOM order. */
export function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(SELECTOR)].filter(
    (el) =>
      !(el as HTMLButtonElement).disabled &&
      el.tabIndex >= 0 &&
      el.getAttribute("tabindex") !== "-1" &&
      !el.closest("[inert],[hidden]"),
  );
}

/** Keeps Tab / Shift+Tab cycling inside `root`. Call from a keydown handler. */
export function trapTab(e: KeyboardEvent, root: HTMLElement): void {
  if (e.key !== "Tab") return;
  const items = focusables(root);
  if (items.length === 0) {
    e.preventDefault();
    root.focus();
    return;
  }
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const active = document.activeElement as HTMLElement | null;
  const inside = !!active && root.contains(active);
  if (!inside) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  } else if (e.shiftKey && (active === first || active === root)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

// Open dialogs, topmost last: only the topmost one traps Tab.
const stack: HTMLElement[] = [];
function onKeydown(e: KeyboardEvent) {
  const top = stack[stack.length - 1];
  if (top) trapTab(e, top);
}

/**
 * Svelte action for modal dialogs: moves focus into `node` on open (to
 * `initial` if given, else the dialog itself), traps Tab while it is the
 * topmost dialog and gives focus back to the opener on close (or to
 * `fallback`, or to <main>, when the opener has left the page).
 */
export function dialogFocus(
  node: HTMLElement,
  opts: { initial?: string; fallback?: () => HTMLElement | null | undefined } = {},
): { destroy: () => void } {
  const opener = document.activeElement as HTMLElement | null;
  if (!node.hasAttribute("tabindex")) node.setAttribute("tabindex", "-1");
  if (stack.length === 0) document.addEventListener("keydown", onKeydown);
  stack.push(node);
  const target = (opts.initial && node.querySelector<HTMLElement>(opts.initial)) || node;
  target.focus({ preventScroll: true });
  return {
    destroy() {
      const i = stack.indexOf(node);
      if (i >= 0) stack.splice(i, 1);
      if (stack.length === 0) document.removeEventListener("keydown", onKeydown);
      // The opener may be gone (e.g. the stop was deleted): try the fallback, then <main>.
      const back =
        (opener?.isConnected && opener !== document.body ? opener : null) ??
        opts.fallback?.() ??
        document.querySelector<HTMLElement>("main");
      if (!back) return;
      if (back.tagName === "MAIN" && !back.hasAttribute("tabindex")) back.setAttribute("tabindex", "-1");
      back.focus({ preventScroll: true });
    },
  };
}
