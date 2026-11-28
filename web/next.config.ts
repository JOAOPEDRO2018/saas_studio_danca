import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // A foto do comprovante vai junto na baixa manual. Ela chega reduzida
    // (uns 300 KB), mas o padrão de 1 MB ficaria no limite para uma foto que o
    // navegador não conseguiu reduzir. O balde aceita até 2 MB; 3 MB dá folga.
    serverActions: { bodySizeLimit: "3mb" },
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
