/** `/.well-known/apple-app-site-association` (contracts/links.md; research S10). Placeholders until plan D1/D6. */
export function buildAasa(cfg: { appleTeamId: string; iosBundleId: string }): object {
  return {
    applinks: {
      details: [
        {
          appIDs: [`${cfg.appleTeamId}.${cfg.iosBundleId}`],
          components: [{ "/": "/i" }, { "/": "/a" }, { "/": "/r" }, { "/": "/auth/confirm" }],
        },
      ],
    },
  };
}
