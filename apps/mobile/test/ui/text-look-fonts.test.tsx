/** 023 T003 [FR-005] Text sets `fontFamily` from the type role; the named face carries the weight, so no `fontWeight`. */
import { describe, expect, it } from "@jest/globals";
import { light } from "@sm/theme";
import { Text } from "@/ui";
import { styleOf } from "../_support";
import { renderApp } from "../render";

const VARIANTS = ["display", "title", "heading", "body", "label", "caption", "time"] as const;

describe("[FR-005] the face carries the weight", () => {
  it.each(VARIANTS)("variant %s: fontFamily from the type role, no fontWeight", async (variant) => {
    const r = await renderApp(<Text variant={variant}>Sample</Text>);
    const s = styleOf(r.view.getByText("Sample"));
    expect(s.fontFamily).toBe(light.font.family[light.type[variant].family]);
    expect(s.fontFamily).not.toBe("System");
    expect(s.fontWeight).toBeUndefined();
    expect(s.fontSize).toBe(light.type[variant].fontSize);
  });
});
