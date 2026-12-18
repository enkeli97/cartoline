import { describe, expect, it } from "vitest";
import { pageHeaders, renderErrorPage, renderLoginPage } from "../../../src/server/oauth/login-page.js";

const login = renderLoginPage({ requestId: 'r"1', redirectHost: "claude.ai", error: "<b>no</b>" });

describe("OAuth pages", () => {
  it.each([["login", login], ["error", renderErrorPage("<b>no</b>")]])("%s page carries the brand, inline only", (_, html) => {
    expect(html).toContain("<svg");
    expect(html).toContain("#F7F2E7");
    expect(html).not.toMatch(/<(script|img|link)\b|url\(|@import|style="/);
    expect(html).toContain("&lt;b&gt;no&lt;/b&gt;");
  });
  it("keeps the form as it was", () => {
    expect(login.match(/<form[\s\S]*<\/form>/)?.[0]).toBe(
      '<form method="post" action="/oauth/authorize"><input type="hidden" name="request_id" value="r&quot;1">' +
        '<label for="u">Nome utente</label><input id="u" name="username" autocomplete="username" autocapitalize="none" required maxlength="64">' +
        '<label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required maxlength="200">' +
        '<button type="submit">Accedi</button></form>',
    );
    expect(login).toContain("Continua solo se hai appena aggiunto Cartoline in Claude da questo dispositivo.");
  });
  it("keeps the CSP", () => {
    expect(pageHeaders(["https://claude.ai/cb"])["Content-Security-Policy"]).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://claude.ai; frame-ancestors 'none'",
    );
  });
});
