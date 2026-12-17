// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { dialogFocus, focusables, trapTab } from "../../src/web/lib/focus.js";

afterEach(() => (document.body.innerHTML = ""));

function setup() {
  document.body.innerHTML = `
    <button id="outside">fuori</button>
    <div id="dlg" tabindex="-1">
      <button id="a">a</button>
      <button id="hidden" disabled>x</button>
      <div inert><button id="inert">i</button></div>
      <a id="b" href="#x">b</a>
      <textarea id="c"></textarea>
    </div>`;
  return document.getElementById("dlg")!;
}

function tab(shift = false): KeyboardEvent {
  return new KeyboardEvent("keydown", { key: "Tab", shiftKey: shift, cancelable: true });
}

describe("focus trap", () => {
  it("lists the focusable elements in order, skipping disabled and inert ones", () => {
    expect(focusables(setup()).map((e) => e.id)).toEqual(["a", "b", "c"]);
  });

  it("wraps Tab from the last element to the first", () => {
    const dlg = setup();
    document.getElementById("c")!.focus();
    const e = tab();
    trapTab(e, dlg);
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement?.id).toBe("a");
  });

  it("wraps Shift+Tab from the first element (or the dialog itself) to the last", () => {
    const dlg = setup();
    for (const start of ["a", "dlg"]) {
      document.getElementById(start)!.focus();
      const e = tab(true);
      trapTab(e, dlg);
      expect(e.defaultPrevented).toBe(true);
      expect(document.activeElement?.id).toBe("c");
    }
  });

  it("pulls focus back in when it escaped the dialog", () => {
    const dlg = setup();
    document.getElementById("outside")!.focus();
    const e = tab();
    trapTab(e, dlg);
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement?.id).toBe("a");
  });

  it("leaves Tab alone in the middle and ignores other keys", () => {
    const dlg = setup();
    document.getElementById("a")!.focus();
    const e = tab();
    trapTab(e, dlg);
    expect(e.defaultPrevented).toBe(false);
    const k = new KeyboardEvent("keydown", { key: "Enter", cancelable: true });
    trapTab(k, dlg);
    expect(k.defaultPrevented).toBe(false);
  });
});

describe("dialogFocus action", () => {
  function press(shift = false) {
    const e = tab(shift);
    document.dispatchEvent(e);
    return e;
  }

  it("moves focus in on open and back to the opener on close", () => {
    const dlg = setup();
    const opener = document.getElementById("outside")!;
    opener.focus();
    const action = dialogFocus(dlg);
    expect(document.activeElement?.id).toBe("dlg");
    action.destroy();
    expect(document.activeElement).toBe(opener);
  });

  it("can focus a chosen element first", () => {
    const dlg = setup();
    const action = dialogFocus(dlg, { initial: "#c" });
    expect(document.activeElement?.id).toBe("c");
    action.destroy();
  });

  it("traps Tab inside the topmost dialog only", () => {
    const dlg = setup();
    const outer = dialogFocus(dlg);
    document.getElementById("c")!.focus();
    expect(press().defaultPrevented).toBe(true);
    expect(document.activeElement?.id).toBe("a");

    const top = document.createElement("div");
    top.innerHTML = `<button id="t1">t1</button><button id="t2">t2</button>`;
    document.body.appendChild(top);
    const inner = dialogFocus(top, { initial: "#t1" });
    document.getElementById("t2")!.focus();
    press();
    expect(document.activeElement?.id).toBe("t1");
    inner.destroy();
    // Focus goes back where it was before the inner dialog opened.
    expect(document.activeElement?.id).toBe("a");
    outer.destroy();
    document.getElementById("c")!.focus();
    expect(press().defaultPrevented).toBe(false);
  });

  it("falls back to a chosen element, else <main>, when the opener is gone", () => {
    const dlg = setup();
    document.body.insertAdjacentHTML("beforeend", `<main id="m"><article data-stop-id="s1"><button id="card">c</button></article></main>`);
    const opener = document.getElementById("outside")!;
    opener.focus();
    const a = dialogFocus(dlg, { fallback: () => document.getElementById("card") });
    opener.remove();
    a.destroy();
    expect(document.activeElement?.id).toBe("card");

    const b = dialogFocus(dlg);
    document.getElementById("card")!.remove();
    b.destroy(); // opener (the card) is gone and no fallback given
    expect(document.activeElement?.tagName).toBe("MAIN");
  });

  it("returns focus to returnTo first, or leaves it alone when returnTo gives false", () => {
    const dlg = setup();
    document.body.insertAdjacentHTML("beforeend", `<button id="mapclose">chiudi</button>`);
    const opener = document.getElementById("outside")!;
    opener.focus();
    const a = dialogFocus(dlg, { returnTo: () => document.getElementById("mapclose") });
    a.destroy();
    expect(document.activeElement?.id).toBe("mapclose");

    opener.focus();
    const b = dialogFocus(dlg, { initial: "#a", returnTo: () => false });
    b.destroy();
    expect(document.activeElement?.id).toBe("a");

    // returnTo with nothing to offer: the opener as usual.
    opener.focus();
    const c = dialogFocus(dlg, { returnTo: () => null });
    c.destroy();
    expect(document.activeElement).toBe(opener);
  });

  it("does not trap Tab for a non-modal panel", () => {
    const dlg = setup();
    const panel = dialogFocus(dlg, { trap: false });
    expect(document.activeElement?.id).toBe("dlg");
    document.getElementById("c")!.focus();
    expect(press().defaultPrevented).toBe(false);
    panel.destroy();
  });
});
