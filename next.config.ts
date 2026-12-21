import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // postgres.js must run in the Node.js runtime, not be bundled for the edge.
  serverExternalPackages: ["postgres"],
};

export default nextConfig;
