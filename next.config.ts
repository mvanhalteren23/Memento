import type { NextConfig } from "next";

const config: NextConfig = {
  // Android Trusted Web Activity verification (built from ANDROID_PACKAGE_NAME / ANDROID_CERT_SHA256).
  async rewrites() {
    return [{ source: "/.well-known/assetlinks.json", destination: "/api/android/assetlinks" }];
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default config;
