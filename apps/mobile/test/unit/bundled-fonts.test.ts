/** 023 [FR-008] ADR 0023: the fonts the `expo-font` plugin builds into the app are exactly the files in assets/fonts, and every face
 * the default look names is one of them (a face missing from the build would fall back to the system font silently). */
import { describe, expect, it, jest } from "@jest/globals";
import { looks } from "@sm/theme";

const { readdirSync, readFileSync } = jest.requireActual("node:fs") as {
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: "utf8"): string;
};
const { join } = jest.requireActual("node:path") as { join(...parts: string[]): string };
declare const __dirname: string;

const root = join(__dirname, "../..");
const files = readdirSync(join(root, "assets/fonts"))
  .filter((f) => f.endsWith(".ttf"))
  .sort();
const config = readFileSync(join(root, "app.config.ts"), "utf8");
const listed = [...config.matchAll(/"\.\/assets\/fonts\/([^"]+\.ttf)"/g)].map((m) => m[1]).sort();

describe("bundled fonts", () => {
  it("the plugin lists every font file, and only those", () => {
    expect(files.length).toBeGreaterThan(0);
    expect(listed).toEqual(files);
  });

  it("every face a named look uses is a bundled file (file name = PostScript name)", () => {
    for (const look of Object.values(looks))
      for (const theme of [look.light, look.dark])
        if (theme.font.named)
          for (const face of Object.values(theme.font.family))
            expect(files).toContain(`${face}.ttf`);
  });
});
