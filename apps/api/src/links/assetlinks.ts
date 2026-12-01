/** `/.well-known/assetlinks.json` (contracts/links.md; research S11). Placeholders until plan D1. */
export function buildAssetLinks(cfg: {
  androidPackage: string;
  androidSha256Fingerprints: string[];
}): object[] {
  return [
    {
      relation: [
        "delegate_permission/common.handle_all_urls",
        "delegate_permission/common.get_login_creds",
      ],
      target: {
        namespace: "android_app",
        package_name: cfg.androidPackage,
        sha256_cert_fingerprints: cfg.androidSha256Fingerprints,
      },
    },
  ];
}
