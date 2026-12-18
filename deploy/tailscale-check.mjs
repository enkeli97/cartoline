// Checks the JSON of `tailscale serve status --json` (read from stdin) for deploy/tailscale.sh.
//   node tailscale-check.mjs pre   before `up`: 443 and 8443 are free or already ours, funnel only on :443
//   node tailscale-check.mjs post  after `up`: 443 -> 127.0.0.1:3001 with funnel, 8443 -> the web app's socket without
// Fails closed (exit 1) on any JSON shape it does not know. Messages are Italian (printed for Antonio).
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Tailscale stores a unix target exactly as given to `serve`: "unix:" and the path, without "//".
const WANT = { 443: "http://127.0.0.1:3001", 8443: "unix:/run/cartoline/web.sock" };
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const only = (o, keys) => Object.keys(o).every((k) => keys.includes(k));

/** Returns the list of problems (empty = OK). */
export function check(raw, phase) {
  const bad = [];
  let cfg;
  try {
    cfg = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return ["JSON non leggibile"];
  }
  if (!isObj(cfg) || !only(cfg, ["TCP", "Web", "AllowFunnel"])) return [`forma sconosciuta: chiavi ${Object.keys(cfg ?? {}).join(", ")}`];
  const tcp = cfg.TCP ?? {};
  const web = cfg.Web ?? {};
  const funnel = cfg.AllowFunnel ?? {};
  if (!isObj(tcp) || !isObj(web) || !isObj(funnel)) return ["forma sconosciuta: TCP, Web o AllowFunnel non sono oggetti"];

  for (const [port, t] of Object.entries(tcp)) {
    if (!isObj(t) || !only(t, ["HTTPS", "HTTP", "TCPForward", "TerminateTLS", "ProxyProtocol"])) return [`forma sconosciuta in TCP ${port}`];
    if (port in WANT && (t.HTTPS !== true || t.TCPForward !== undefined)) bad.push(`${port}: non è un servizio HTTPS (${t.TCPForward ?? "?"})`);
  }
  const ours = {}; // port -> host:port key of our handler
  for (const [hostPort, w] of Object.entries(web)) {
    const m = /^([^:]+):(\d+)$/.exec(hostPort);
    if (!m || !isObj(w) || !only(w, ["Handlers"]) || !isObj(w.Handlers)) return [`forma sconosciuta in Web ${hostPort}`];
    const port = m[2];
    for (const [path, h] of Object.entries(w.Handlers)) {
      if (!isObj(h) || !only(h, ["Proxy", "Path", "Text"])) return [`forma sconosciuta in ${hostPort}${path}`];
      if (!(port in WANT)) continue;
      if (path !== "/" || h.Proxy !== WANT[port]) bad.push(`${port}${path} -> ${h.Proxy ?? h.Path ?? h.Text ?? "?"}`);
      else ours[port] = hostPort;
    }
  }
  for (const [hostPort, on] of Object.entries(funnel)) {
    if (typeof on !== "boolean" || !/^[^:]+:\d+$/.test(hostPort)) return [`forma sconosciuta in AllowFunnel ${hostPort}`];
    if (on && !hostPort.endsWith(":443")) bad.push(`funnel attivo su ${hostPort}: è ammesso solo su :443`);
  }
  if (phase === "post") {
    if (!ours[443]) bad.push(`443 non punta a ${WANT[443]}`);
    else if (funnel[ours[443]] !== true) bad.push(`funnel non attivo su ${ours[443]}`);
    if (!ours[8443]) bad.push(`8443 non punta a ${WANT[8443]}`);
  }
  return bad;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const phase = process.argv[2];
  if (phase !== "pre" && phase !== "post") {
    console.error("Uso: node tailscale-check.mjs pre|post < serve-status.json");
    process.exit(2);
  }
  const bad = check(readFileSync(0, "utf8"), phase);
  if (bad.length) {
    console.error(`Configurazione Tailscale non valida (${phase}):\n  ${bad.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`ok: configurazione Tailscale (${phase})`);
}
