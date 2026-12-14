import type { NextFunction, Request, Response } from "express";

function list(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);
}

/** Origins allowed to call the API from a browser (APP_ORIGIN + ALLOWED_ORIGINS). */
export function allowedOrigins(): string[] {
  const configured = [...list("ALLOWED_ORIGINS"), ...list("APP_ORIGIN")];
  if (configured.length > 0) return configured;
  const domain = process.env.APP_DOMAIN?.trim();
  return domain ? [`https://${domain}`] : [];
}

function isHttps(req: Request): boolean {
  if (req.secure) return true;
  return req.headers["x-forwarded-proto"] === "https";
}

/**
 * Baseline security headers. The CSP is only sent in production so the Vite
 * dev server (inline refresh script) keeps working.
 */
export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), display-capture=(self), geolocation=()");

  if (isHttps(req)) {
    res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  }

  if (process.env.NODE_ENV === "production") {
    // FRAME_ANCESTORS defaults to 'self'. Deployments embedded in a preview
    // frame must list the parent origin explicitly, e.g. https://*.manus.ai.
    const frameAncestors = process.env.FRAME_ANCESTORS?.trim() || "'self'";
    const connectSrc = process.env.CSP_CONNECT_SRC?.trim() || "'self' https: wss:";
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "media-src 'self' blob:",
        `connect-src ${connectSrc}`,
        "worker-src 'self' blob:",
        "manifest-src 'self'",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'",
        `frame-ancestors ${frameAncestors}`,
      ].join("; ")
    );
  }

  next();
}

function rejectCsrf(res: Response): void {
  res.status(403).json({ error: "Origem não autorizada" });
}

/**
 * Blocks cross-site state-changing requests. Browsers always send `Origin` on
 * CORS/fetch POSTs; non-browser clients (Android app, scripts) send none and
 * keep working because they authenticate with an explicit header.
 */
export function csrfGuard(req: Request, res: Response, next: NextFunction): void {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    next();
    return;
  }

  const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
  const allowed = allowedOrigins();

  if (origin) {
    const sameHost = (() => {
      try {
        return new URL(origin).host === req.headers.host;
      } catch {
        return false;
      }
    })();
    if (!sameHost && !allowed.includes(origin)) {
      rejectCsrf(res);
      return;
    }
  } else if (req.headers["sec-fetch-site"] === "cross-site") {
    rejectCsrf(res);
    return;
  }

  next();
}
