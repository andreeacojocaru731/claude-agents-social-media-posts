import type { NextConfig } from "next";

const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];

// SEC-09: baseline security headers on every response.
const baseline = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

// Page CSP: blocks clickjacking, plugins and base-tag tricks. script-src is left to Next's inline bootstrap scripts
// (a nonce-based script policy is a follow-up). The image route sets its own stricter CSP, so this is page-only.
const pageCsp = [
  {
    key: "Content-Security-Policy",
    value: "base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors 'none'; img-src 'self' blob: data:",
  },
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["pg"],
  poweredByHeader: false,
  // Dev server only (ignored by `next build`/`next start`): Next 16 refuses the live-reload connection from any address
  // other than localhost, which leaves the page un-hydrated, so buttons such as "Add picture" do nothing. This lets the
  // app work when opened by the machine's home-network address (for example http://192.168.1.25:3000).
  allowedDevOrigins: ["192.168.*.*"],
  // ADR-0003: the gallery and the API expose user pictures and must never be indexed.
  async headers() {
    return [
      { source: "/:path*", headers: baseline },
      { source: "/", headers: [...noindex, ...pageCsp] },
      { source: "/api/:path*", headers: noindex },
      // ADR-0004 s. 10.2 / SEC-24: owner tools are never indexed, framed or cached.
      { source: "/owner/:path*", headers: [...noindex, ...pageCsp, { key: "Cache-Control", value: "private, no-store" }] },
    ];
  },
};

export default nextConfig;
