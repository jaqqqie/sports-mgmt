// Production build for @sm/api (T075). Workspace packages (`@sm/*`) export TypeScript source with
// `.js` specifiers, which plain `tsc` output cannot load at runtime, so the API is bundled: `@sm/*`
// is compiled in; npm dependencies stay external and load from node_modules. Type checking is
// `pnpm typecheck` (tsc --noEmit); this step only emits.
import { build } from "esbuild";

await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  logLevel: "warning",
  plugins: [
    {
      name: "externalize-npm-deps",
      setup(b) {
        // Bare specifiers other than @sm/* (and node: builtins) stay as runtime imports.
        b.onResolve({ filter: /^[^./]/ }, (args) =>
          args.path.startsWith("@sm/") ? undefined : { path: args.path, external: true },
        );
      },
    },
  ],
});
