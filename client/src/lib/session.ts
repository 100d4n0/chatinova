const STORAGE_KEY = "nexo.session.token";

/**
 * The session cookie is the primary transport, but the embedded Preview frame
 * can be treated as a third-party context and have cookies blocked. Keeping the
 * token in localStorage and sending it as a header makes the session survive
 * that case without weakening the cookie for normal browsing.
 *
 * First-party deployments (own domain, COOKIE_SAME_SITE=lax) do not need the
 * localStorage fallback; removing it is tracked as the next hardening step.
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

/**
 * Attachment URLs carry a short-lived, per-viewer file token (`?ft=`), never
 * the session token. The server still accepts the session cookie for direct
 * navigation in first-party deployments.
 */
export function attachmentUrl(message: { id: number; fileToken?: string | null }): string {
  const base = `${getServerOrigin()}/api/files/${message.id}`;
  return message.fileToken ? `${base}?ft=${encodeURIComponent(message.fileToken)}` : base;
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
