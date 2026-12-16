export type Config = {
  nodeEnv: "production" | "development" | "test";
  dbPath: string;
  port: number;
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

const DEFAULT_REDIRECTS = ["https://claude.ai/api/mcp/auth_callback"];

function parsePort(env: Record<string, string | undefined>, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!/^\d+$/.test(raw.trim()) || !Number.isInteger(n) || n < 1 || n > 65535)
    throw new ConfigError(`${name} deve essere un numero intero tra 1 e 65535.`);
  return n;
}

function parsePublicUrl(raw: string, production: boolean): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError("VIAGGI_PUBLIC_URL non è un indirizzo valido.");
  }
  if (production && url.protocol !== "https:") throw new ConfigError("VIAGGI_PUBLIC_URL deve usare https.");
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new ConfigError("VIAGGI_PUBLIC_URL deve usare http o https.");
  if ((url.pathname !== "" && url.pathname !== "/") || url.search !== "" || url.hash !== "")
    throw new ConfigError("VIAGGI_PUBLIC_URL non deve contenere percorso, parametri o frammento.");
  return url;
}

/** Reads the process environment once. Throws ConfigError (Italian) on anything unsafe. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const nodeEnv = env.NODE_ENV === "production" ? "production" : env.NODE_ENV === "test" ? "test" : "development";
  const production = nodeEnv === "production";

  const dbPath = env.VIAGGI_DB;
  if (!dbPath) throw new ConfigError("indica il database con la variabile VIAGGI_DB.");
  const port = parsePort(env, "PORT", 3000);
  const mcpPort = parsePort(env, "MCP_PORT", 3001);

  const devUser = env.VIAGGI_DEV_USER || undefined;
  const mcpDevUser = env.VIAGGI_MCP_DEV_USER || undefined;
  if (production) {
    if (devUser) throw new ConfigError("in produzione VIAGGI_DEV_USER non deve essere impostata.");
    if (mcpDevUser) throw new ConfigError("in produzione VIAGGI_MCP_DEV_USER non deve essere impostata.");
  }

  let publicUrl: string | null = null;
  let publicHost: string | null = null;
  if (env.VIAGGI_PUBLIC_URL) {
    const url = parsePublicUrl(env.VIAGGI_PUBLIC_URL, production);
    publicUrl = url.origin;
    publicHost = url.hostname.toLowerCase();
  } else if (production) {
    throw new ConfigError("in produzione VIAGGI_PUBLIC_URL è obbligatoria.");
  }

  const rawRedirects = env.VIAGGI_OAUTH_REDIRECTS;
  const redirectUris =
    rawRedirects === undefined
      ? [...DEFAULT_REDIRECTS]
      : rawRedirects.split(",").map((s) => s.trim()).filter((s) => s !== "");
  if (production) {
    if (redirectUris.length === 0) throw new ConfigError("VIAGGI_OAUTH_REDIRECTS non deve essere vuota.");
    for (const uri of redirectUris) {
      let ok = false;
      try {
        ok = new URL(uri).protocol === "https:";
      } catch {
        ok = false;
      }
      if (!ok) throw new ConfigError("in produzione ogni indirizzo di VIAGGI_OAUTH_REDIRECTS deve usare https.");
    }
  }

  return { nodeEnv, dbPath, port, mcpPort, publicUrl, publicHost, redirectUris, devUser, mcpDevUser };
}
