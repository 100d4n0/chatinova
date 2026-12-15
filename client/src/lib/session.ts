const STORAGE_KEY = "nexo.session.token";

/**
 * The session cookie is the primary transport, but the embedded Preview frame
 * can be treated as a third-party context and have cookies blocked. Keeping the
 * token in localStorage and sending it as a header makes the session survive
 * that case without weakening the cookie for normal browsing.
 */
export function getSessionToken(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setSessionToken(token: string | null | undefined): void {
  try {
    if (token) window.localStorage.setItem(STORAGE_KEY, token);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage can be unavailable in private modes; the cookie still works.
  }
}

export function clearSessionToken(): void {
  setSessionToken(null);
}

export function withSessionToken(url: string): string {
  const token = getSessionToken();
  if (!token) return url;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}t=${encodeURIComponent(token)}`;
}

export function getServerOrigin(): string {
  try {
    const configured = window.localStorage.getItem("nexo.api.url")?.trim() ?? "";
    if (configured) {
      const absolute = new URL(configured, window.location.origin);
      absolute.pathname = absolute.pathname.replace(/\/api\/trpc\/?$/, "");
      absolute.search = "";
      absolute.hash = "";
      return absolute.toString().replace(/\/$/, "");
    }
  } catch {
    // Fall back to the origin that served the web app.
  }
  return window.location.origin;
}
