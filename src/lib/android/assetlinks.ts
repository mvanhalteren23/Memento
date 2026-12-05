/**
 * Digital Asset Links for the Trusted Web Activity, built from env vars:
 *   ANDROID_PACKAGE_NAME  e.g. io.github.mvanhalteren23.memento
 *   ANDROID_CERT_SHA256   the signing certificate's SHA-256 fingerprint(s), comma-separated
 * With either missing or malformed, an empty list is served: the app still works, Chrome just
 * shows a small address bar at the top (it can't verify the app owns the site).
 */
const PKG_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

export function androidPackage(env: NodeJS.ProcessEnv = process.env): string | null {
  const p = (env.ANDROID_PACKAGE_NAME ?? "").trim();
  return PKG_RE.test(p) && p.length <= 200 ? p : null;
}

/** "ab:cd:…" or "ABCD…" (64 hex) -> "AB:CD:…"; anything else -> null. */
export function normalizeFingerprint(s: string): string | null {
  const hex = s.trim().replace(/[:\s]/g, "").toUpperCase();
  if (!/^[0-9A-F]{64}$/.test(hex)) return null;
  return hex.match(/../g)!.join(":");
}

export function assetLinks(env: NodeJS.ProcessEnv = process.env) {
  const pkg = androidPackage(env);
  const certs = [...new Set((env.ANDROID_CERT_SHA256 ?? "").split(",").map(normalizeFingerprint).filter((c): c is string => !!c))];
  if (!pkg || !certs.length) return [];
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: pkg, sha256_cert_fingerprints: certs },
    },
  ];
}
