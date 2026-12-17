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

const STYLE = `body{font-family:system-ui,-apple-system,sans-serif;margin:0;padding:24px;background:#faf7f2;color:#222}
main{max-width:380px;margin:8vh auto 0}h1{font-size:1.6rem;margin:0 0 12px}
label{display:block;margin:16px 0 4px;font-weight:600}
input{width:100%;box-sizing:border-box;padding:12px;font-size:1rem;border:1px solid #bbb;border-radius:8px}
button{margin-top:24px;width:100%;padding:14px;font-size:1rem;border:0;border-radius:8px;background:#1f5f4a;color:#fff}
.err{color:#a40000;font-weight:600}`;

const shell = (body: string) =>
  `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Accedi a Cartoline</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`;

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
