type Pub = { publicUrl: string };

export function protectedResourceMetadata(cfg: Pub) {
  return {
    resource: `${cfg.publicUrl}/mcp`,
    authorization_servers: [cfg.publicUrl],
    scopes_supported: ["cartoline"],
    bearer_methods_supported: ["header"],
    resource_name: "Cartoline",
  };
}

export function authServerMetadata(cfg: Pub) {
  const p = cfg.publicUrl;
  return {
    issuer: p,
    authorization_endpoint: `${p}/oauth/authorize`,
    token_endpoint: `${p}/oauth/token`,
    registration_endpoint: `${p}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["cartoline", "offline_access"],
  };
}
