/** The Android intent filters open the app for the invite (`/i`), registration (`/r`) and admin invite (`/a`) links on the links host. */
import { describe, expect, it } from "@jest/globals";
import type { ConfigContext } from "expo/config";
import buildConfig from "../../app.config";

const host = process.env.EXPO_PUBLIC_LINKS_HOST ?? "links.example.invalid";
describe("[R17] app.config Android intent filters", () => {
  it("include /i, /r and /a on the links host", () => {
    const config = buildConfig({ config: {} } as unknown as ConfigContext);
    const data = (config.android?.intentFilters ?? []).flatMap((f) => f.data ?? []);
    const paths = data
      .filter((d) => d.scheme === "https" && d.host === host)
      .map((d) => d.pathPrefix);
    expect(paths).toEqual(expect.arrayContaining(["/i", "/r", "/a"]));
  });
});
