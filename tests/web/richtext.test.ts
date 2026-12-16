import { describe, expect, it } from "vitest";
import { renderRichText } from "../../src/web/lib/richtext.js";

describe("renderRichText", () => {
  it("escapes html", () => {
    expect(renderRichText("<script>alert(1)</script> & x")).toBe("&lt;script&gt;alert(1)&lt;/script&gt; &amp; x");
  });
  it("renders bold, italic and newlines", () => {
    expect(renderRichText("a **b** *c*\nd")).toBe("a <strong>b</strong> <em>c</em><br>d");
  });
  it("leaves unmatched asterisks as text", () => {
    expect(renderRichText("5 * 3 and *open")).toBe("5 * 3 and *open");
  });
  it("nests italic inside bold", () => {
    expect(renderRichText("**a *b* c**")).toBe("<strong>a <em>b</em> c</strong>");
  });
  it("nests bold inside italic", () => {
    expect(renderRichText("*a **b** c*")).toBe("<em>a <strong>b</strong> c</em>");
  });
  it("keeps two separate bold runs apart", () => {
    expect(renderRichText("**a** e **b**")).toBe("<strong>a</strong> e <strong>b</strong>");
  });
  it("still escapes html inside nested markup", () => {
    expect(renderRichText("**a *<b>* c**")).toBe("<strong>a <em>&lt;b&gt;</em> c</strong>");
  });
});
