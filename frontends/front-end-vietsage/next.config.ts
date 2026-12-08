import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  compiler: {
    removeConsole: process.env.NODE_ENV === "production" ? true : false,
  },
  allowedDevOrigins: [
    "*.devtunnels.ms",
    "*.ngrok.io",
    "*.ngrok-free.app",
    "desktop-j0ed8uv.taile58050.ts.net",
    "localhost",
    "booking.localhost",
    "vietsage.localhost",
    "booking.vietsage.localhost",
    "127.0.0.1",
  ],
  turbopack: {
    root: process.cwd(),
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
  async rewrites() {
    const backendUrl =
      process.env.AUTH_API_BASE_URL ||
      process.env.INTERNAL_API_BASE_URL ||
      "http://localhost:8080";
    return [
      {
        source: "/api/v1/public/booking/:path*",
        destination: `${backendUrl}/api/v1/public/booking/:path*`,
      },
      {
        source: "/socket.io",
        destination: `${backendUrl}/socket.io/`,
      },
      {
        source: "/socket.io/:path*",
        destination: `${backendUrl}/socket.io/:path*`,
      },
    ];
  },
};

export default nextConfig;
