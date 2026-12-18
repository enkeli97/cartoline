/** Headers for every HTML page; the form may only post to this origin and to the allowlisted redirect origins. */
export function pageHeaders(redirectUris: string[]): Record<string, string> {
  const origins = [...new Set(redirectUris.map((u) => new URL(u).origin))];
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${origins.join(" ")}; frame-ancestors 'none'`,
    // same-origin, not no-referrer: under no-referrer browsers post the form with `Origin: null`,
    // which the public listener's Origin guard refuses. Cross-origin redirects still get no referrer.
    "Referrer-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  };
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const STYLE = `body{font-family:system-ui,-apple-system,sans-serif;margin:0;padding:24px;background:#F7F2E7;color:#1F3642}
body::before{content:"";position:fixed;top:0;left:0;right:0;height:6px;background:repeating-linear-gradient(135deg,#C8423B 0 9px,transparent 9px 13px,#3C5A99 13px 22px,transparent 22px 26px)}
main{max-width:380px;margin:8vh auto 0}
.logo{display:block;width:56px;height:56px;margin:0 0 12px}
h1{font:italic 500 1.9rem Georgia,serif;margin:0 0 12px}
label{display:block;margin:16px 0 4px;font-weight:600}
input{width:100%;box-sizing:border-box;padding:12px;font-size:1rem;border:1px solid #1F3642;border-radius:8px;background:#fff;color:#1F3642}
button{margin-top:24px;width:100%;min-height:44px;padding:14px;font-size:1rem;border:0;border-radius:8px;background:#1F3642;color:#fff}
:focus-visible{outline:3px solid #3C5A99;outline-offset:2px}
.err{color:#B5452F;font-weight:600}`;

/** The Cartoline logo, same drawing as src/web/public/brand/logo.svg (tests/web/brand.test.ts keeps them equal). Constant: no user data. */
const LOGO = `<svg class="logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="56" height="56" aria-hidden="true" focusable="false"><g transform="rotate(-7 32 32)">
    <rect x="6" y="14" width="52" height="36" rx="3" fill="#fff" stroke="#1F3642" stroke-width="3"/>
    <path d="M34 21v22" stroke="#1F3642" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M39 36h13 M39 42h10" stroke="#1F3642" stroke-width="2.4" stroke-linecap="round"/>
    <rect x="43" y="19" width="10" height="11" rx="1" fill="#B5452F"/>
    <path d="M12 27q3.5-3.5 7 0t7 0 M12 35q3.5-3.5 7 0t7 0" fill="none" stroke="#3C5A99" stroke-width="2.6" stroke-linecap="round"/>
  </g></svg>`;

const shell = (body: string) =>
  `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Accedi a Cartoline</title><style>${STYLE}</style></head><body><main>${LOGO}${body}</main></body></html>`;

export function renderLoginPage(o: { requestId: string; redirectHost: string; error?: string }): string {
  return shell(
    `<h1>Accedi a Cartoline</h1><p>Claude (${esc(o.redirectHost)}) chiede di leggere e modificare i tuoi viaggi.</p><p>Continua solo se hai appena aggiunto Cartoline in Claude da questo dispositivo.</p>` +
      (o.error ? `<p class="err">${esc(o.error)}</p>` : "") +
      `<form method="post" action="/oauth/authorize"><input type="hidden" name="request_id" value="${esc(o.requestId)}">` +
      `<label for="u">Nome utente</label><input id="u" name="username" autocomplete="username" autocapitalize="none" required maxlength="64">` +
      `<label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required maxlength="200">` +
      `<button type="submit">Accedi</button></form>`,
  );
}

export function renderErrorPage(message: string): string {
  return shell(`<h1>Cartoline</h1><p class="err">${esc(message)}</p>`);
}
