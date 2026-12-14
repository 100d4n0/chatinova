export function getAppOrigin(): string {
  const configured = process.env.APP_ORIGIN?.trim();
  const domain = process.env.APP_DOMAIN?.trim();
  const value = configured || (domain ? `https://${domain}` : "");
  if (!value) throw new Error("APP_ORIGIN or APP_DOMAIN is required");

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("APP_ORIGIN must be an absolute HTTP(S) origin");
  }

  const insecureLocalHttp = process.env.ALLOW_INSECURE_LOCAL_HTTP === "true";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && insecureLocalHttp)) {
    throw new Error("APP_ORIGIN must use HTTPS outside explicit local HTTP mode");
  }
  if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error("APP_ORIGIN must contain only an origin, without credentials, path, query, or fragment");
  }

  return parsed.origin;
}
