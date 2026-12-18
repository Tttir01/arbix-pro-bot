import { checkServerIdentity, type PeerCertificate } from "node:tls";

export interface DatabaseTransportConfig {
  connectionString: string;
  ssl?: {
    rejectUnauthorized: true;
    checkServerIdentity: (serverName: string, certificate: PeerCertificate) => Error | undefined;
  };
}

export interface DatabaseTransportOptions {
  /** Explicit opt-in for the trusted Docker Compose `postgres` service alias only. */
  allowPlaintextPostgresService?: boolean;
}

export const DATABASE_POOL_LIMITS = {
  max: 10,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 15_000,
} as const;

export function databasePoolConfig(connectionString: string, options: DatabaseTransportOptions = {}) {
  return {
    ...databaseTransportConfig(connectionString, options),
    ...DATABASE_POOL_LIMITS,
  };
}

/** Loopback/socket endpoints may remain plaintext; all other hosts require verified TLS by default. */
export function databaseTransportConfig(
  connectionString: string,
  options: DatabaseTransportOptions = {},
): DatabaseTransportConfig {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use the postgres or postgresql scheme");
  }

  // node-postgres gives the `host` query parameter precedence over the URL authority.
  // Apply the transport policy to that effective endpoint, not just url.hostname.
  const hostname = url.hostname.toLowerCase();
  const configuredHosts = url.searchParams.getAll("host");
  if (configuredHosts.length > 1) {
    throw new Error("DATABASE_URL must not contain duplicate host parameters");
  }
  const configuredHost = configuredHosts[0];
  const effectiveHost = (configuredHost || hostname).toLowerCase();
  const isLoopbackHost = ["localhost", "127.0.0.1", "[::1]"].includes(effectiveHost);
  const isUnixSocket = effectiveHost.startsWith("/");
  const isOptedInPostgresService =
    effectiveHost === "postgres" && options.allowPlaintextPostgresService === true;
  if (isLoopbackHost || isUnixSocket || isOptedInPostgresService) return { connectionString };
  if (!effectiveHost) throw new Error("DATABASE_URL must specify a PostgreSQL hostname or local socket");

  // pg parses connectionString after merging Pool options, so any ssl* URL parameter can replace
  // the explicit ssl object. Strip URL TLS parameters and enforce TLS verification only via Pool.ssl.
  for (const parameter of ["ssl", "sslmode", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat"]) {
    url.searchParams.delete(parameter);
  }
  const expectedHostname = effectiveHost.replace(/^\[|\]$/g, "");
  return {
    connectionString: url.toString(),
    ssl: {
      rejectUnauthorized: true,
      checkServerIdentity: (_serverName, certificate) =>
        checkServerIdentity(expectedHostname, certificate),
    },
  };
}
