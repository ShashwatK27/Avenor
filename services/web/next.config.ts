import type { NextConfig } from "next";

// Where the Django control-plane lives. In local dev it's on :8000.
const BACKEND_ORIGIN = process.env.BACKEND_ORIGIN ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Keep the trailing slash the Django API requires: without this, Next 308s
  // /api/auth/login/ -> /api/auth/login before the rewrite runs.
  skipTrailingSlashRedirect: true,
  // Security headers for every response. CSP is kept dev-compatible (Next's
  // HMR needs 'unsafe-eval'/'unsafe-inline'); for production, tighten script-src
  // with per-request nonces. frame-ancestors + X-Frame-Options stop clickjacking.
  async headers() {
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ");
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },

  // Proxy /api/* to the Django backend so the browser only ever talks to
  // this same origin — no CORS setup needed on the backend.
  async rewrites() {
    // Re-add the trailing slash the Django API requires (Next strips it from
    // the captured path); include a slashless fallback just in case.
    return [
      { source: "/api/:path*/", destination: `${BACKEND_ORIGIN}/api/:path*/` },
      { source: "/api/:path*", destination: `${BACKEND_ORIGIN}/api/:path*/` },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
