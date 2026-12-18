import type { ListenTarget } from "./listen.js";

export type Config = {
  nodeEnv: "production" | "development" | "test";
  dbPath: string;
  /** Web app listener. In production always a unix socket: only root (tailscaled) and cartoline reach it. */
  webListen: ListenTarget;
  mcpPort: number;
  publicUrl: string | null;
  publicHost: string | null;
  redirectUris: string[];
  devUser?: string;
  mcpDevUser?: string;
};

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

const DEFAULT_REDIRECTS = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];

function parsePort(env: Record<string, string | undefined>, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!/^\d+$/.test(raw.trim()) || !Number.isInteger(n) || n < 1 || n > 65535)
    throw new ConfigError(`${name} deve essere un numero intero tra 1 e 65535.`);
  return n;
}

/** macOS allows 103 bytes plus the final NUL for a socket path, Linux 107. */
const MAX_SOCKET_PATH = 103;

/**
 * Where the web app listens. It trusts Tailscale-User-Login, and any local process can connect to a
 * TCP port, so production accepts only a unix socket (CARTOLINE_WEB_SOCKET), never PORT.
 */
function parseWebListen(env: Record<string, string | undefined>, production: boolean): ListenTarget {
  const path = env.CARTOLINE_WEB_SOCKET;
  if (path) {
    if (env.PORT)
      throw new ConfigError("PORT e CARTOLINE_WEB_SOCKET non vanno impostate insieme: la web app ascolta su una porta o su un socket.");
    if (!path.startsWith("/") || path.endsWith("/") || Buffer.byteLength(path) > MAX_SOCKET_PATH)
      throw new ConfigError(`CARTOLINE_WEB_SOCKET deve essere il percorso assoluto di un file, lungo al massimo ${MAX_SOCKET_PATH} byte.`);
    return { path };
  }
  if (production)
    throw new ConfigError("in produzione CARTOLINE_WEB_SOCKET è obbligatoria: la web app non può ascoltare su una porta TCP (PORT).");
  return { port: parsePort(env, "PORT", 3000) };
}

function parsePublicUrl(raw: string, production: boolean): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError("CARTOLINE_PUBLIC_URL non è un indirizzo valido.");
  }
  if (production && url.protocol !== "https:") throw new ConfigError("CARTOLINE_PUBLIC_URL deve usare https.");
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new ConfigError("CARTOLINE_PUBLIC_URL deve usare http o https.");
  if (url.username !== "" || url.password !== "")
    throw new ConfigError("CARTOLINE_PUBLIC_URL non deve contenere nome utente o password.");
  if ((url.pathname !== "" && url.pathname !== "/") || url.search !== "" || url.hash !== "")
    throw new ConfigError("CARTOLINE_PUBLIC_URL non deve contenere percorso, parametri o frammento.");
  return url;
}

/** https, a domain name (no localhost, no IPv4/IPv6 literal), no userinfo, no fragment. */
function isPublicHttpsRedirect(uri: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.hash !== "") return false;
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (host.startsWith("[") || /^[\d.]+$/.test(host)) return false; // IPv6 or IPv4 literal
  if (host === "localhost" || host.endsWith(".localhost")) return false;
  return true;
}

/** Reads the process environment once. Throws ConfigError (Italian) on anything unsafe. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  // Fail closed: a typo such as "Production" must never silently select development behaviour.
  const rawEnv = env.NODE_ENV;
  if (rawEnv !== undefined && rawEnv !== "" && rawEnv !== "production" && rawEnv !== "development" && rawEnv !== "test")
    throw new ConfigError("NODE_ENV deve essere production, development o test.");
  const nodeEnv = rawEnv === "production" || rawEnv === "test" ? rawEnv : "development";
  const production = nodeEnv === "production";

  const dbPath = env.CARTOLINE_DB;
  if (!dbPath) throw new ConfigError("indica il database con la variabile CARTOLINE_DB.");
  const webListen = parseWebListen(env, production);
  const mcpPort = parsePort(env, "MCP_PORT", 3001);

  const devUser = env.CARTOLINE_DEV_USER || undefined;
  const mcpDevUser = env.CARTOLINE_MCP_DEV_USER || undefined;
  if (production) {
    if (devUser) throw new ConfigError("in produzione CARTOLINE_DEV_USER non deve essere impostata.");
    if (mcpDevUser) throw new ConfigError("in produzione CARTOLINE_MCP_DEV_USER non deve essere impostata.");
  }

  let publicUrl: string | null = null;
  let publicHost: string | null = null;
  if (env.CARTOLINE_PUBLIC_URL) {
    const url = parsePublicUrl(env.CARTOLINE_PUBLIC_URL, production);
    publicUrl = url.origin;
    publicHost = url.hostname.toLowerCase();
  } else if (production) {
    throw new ConfigError("in produzione CARTOLINE_PUBLIC_URL è obbligatoria.");
  }

  const rawRedirects = env.CARTOLINE_OAUTH_REDIRECTS;
  const redirectUris =
    rawRedirects === undefined
      ? [...DEFAULT_REDIRECTS]
      : rawRedirects.split(",").map((s) => s.trim()).filter((s) => s !== "");
  if (production) {
    if (redirectUris.length === 0) throw new ConfigError("CARTOLINE_OAUTH_REDIRECTS non deve essere vuota.");
    for (const uri of redirectUris) {
      if (!isPublicHttpsRedirect(uri))
        throw new ConfigError(
          "in produzione ogni indirizzo di CARTOLINE_OAUTH_REDIRECTS deve usare https, un nome di dominio pubblico, senza credenziali né frammento.",
        );
    }
  }

  return { nodeEnv, dbPath, webListen, mcpPort, publicUrl, publicHost, redirectUris, devUser, mcpDevUser };
}
