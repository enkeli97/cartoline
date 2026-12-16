type Pub = { publicUrl: string };

export function protectedResourceMetadata(cfg: Pub) {
  return {
    resource: `${cfg.publicUrl}/mcp`,
    authorization_servers: [cfg.publicUrl],
    scopes_supported: ["viaggi"],
    bearer_methods_supported: ["header"],
    resource_name: "Viaggi",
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
    scopes_supported: ["viaggi", "offline_access"],
  };
}
