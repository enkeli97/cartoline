import type { Config } from "../config.js";
import type { Db } from "../db/index.js";

export type OAuthDeps = {
  db: Db;
  config: Pick<Config, "publicUrl" | "redirectUris">;
  now?: () => Date;
};

export const NO_STORE = { "Cache-Control": "no-store" } as const;

export function publicUrlOf(deps: OAuthDeps): string {
  if (!deps.config.publicUrl) throw new Error("CARTOLINE_PUBLIC_URL è obbligatoria per gli endpoint OAuth.");
  return deps.config.publicUrl;
}
