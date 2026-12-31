export type WebViewTarget = { url: string; origin: string };

export function resolveWebViewTarget(
  configuredUrl: string | undefined,
  apiBaseUrl: string,
  requestedPath = "/"
): WebViewTarget {
  const rawUrl = configuredUrl?.trim() || apiBaseUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Configure uma URL HTTPS válida para a interface web.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error(
      "A interface web precisa usar HTTPS para proteger sua sessão."
    );
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(
      "A URL da interface web não pode conter credenciais, parâmetros ou fragmentos."
    );
  }

  const basePath = parsed.pathname.replace(/\/+$/, "");
  const suffix = requestedPath.startsWith("/") ? requestedPath : `/${requestedPath}`;
  const path = `${basePath}${suffix === "/" ? "" : suffix}`;
  return { url: `${parsed.origin}${path}`, origin: parsed.origin };
}

export function isAllowedWebViewUrl(
  url: string,
  allowedOrigin: string
): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.origin === allowedOrigin;
  } catch {
    return false;
  }
}
