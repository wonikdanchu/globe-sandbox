import type { NextConfig } from "next";

const staticCache = "public, max-age=86400, stale-while-revalidate=604800";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The bottom corners hold the globe controls.
  devIndicators: { position: "top-left" },
  async headers() {
    return [
      {
        source: "/data/:path*",
        headers: [{ key: "Cache-Control", value: staticCache }]
      },
      {
        source: "/data/countries-50m.json",
        headers: [{ key: "Cache-Control", value: staticCache }]
      },
      {
        source: "/textures/:path*",
        headers: [{ key: "Cache-Control", value: staticCache }]
      }
    ];
  }
};

export default nextConfig;
