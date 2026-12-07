import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
  },
  async rewrites() {
    const backend = process.env.INTERNAL_API_BASE_URL || "http://127.0.0.1:8080";
    return [
      {
        source: "/api/v1/public/booking/:path*",
        destination: `${backend}/api/v1/public/booking/:path*`,
      },
    ];
  },
};

export default nextConfig;
