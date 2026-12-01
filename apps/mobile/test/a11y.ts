/**
 * `expectAccessible(rendered)`: the automated half of FR-030 (contract in `_helpers.d.ts`). Walks the
 * rendered host tree and fails with one line per violation.
 */

import { expect } from "@jest/globals";
import { themeFor } from "@sm/theme";
import { StyleSheet } from "react-native";
import type { TestInstance } from "test-renderer";
import type { ExpectAccessible } from "./_helpers";

const INTERACTIVE_ROLES = new Set([
  "button",
  "link",
  "switch",
  "checkbox",
  "radio",
  "textfield",
  "search",
  "tab",
  "imagebutton",
]);
const MIN_TARGET = themeFor("light").size.minTapTarget;
const DANGER = new Set([
  themeFor("light").color.danger.toLowerCase(),
  themeFor("dark").color.danger.toLowerCase(),
]);

type Insets = number | { top?: number; bottom?: number; left?: number; right?: number } | undefined;
const inset = (h: Insets, a: "top" | "left", b: "bottom" | "right"): number =>
  typeof h === "number" ? h * 2 : (h?.[a] ?? 0) + (h?.[b] ?? 0);

const roleOf = (n: TestInstance): string | undefined =>
  (n.props.accessibilityRole as string | undefined) ?? (n.props.role as string | undefined);

const isTextInput = (n: TestInstance) => /TextInput/.test(n.type);
const isSwitch = (n: TestInstance) => /Switch/.test(n.type);

function textOf(n: TestInstance | string): string {
  if (typeof n === "string") return n;
  return n.children.map(textOf).join("");
}

function nameOf(n: TestInstance): string {
  const p = n.props;
  const label = p.accessibilityLabel ?? p["aria-label"];
  if (typeof label === "string" && label.trim()) return label.trim();
  return textOf(n).trim();
}

function isHidden(n: TestInstance): boolean {
  const p = n.props;
  return (
    p.accessibilityElementsHidden === true ||
    p["aria-hidden"] === true ||
    p.importantForAccessibility === "no-hide-descendants"
  );
}

function isPressableHost(n: TestInstance): boolean {
  const p = n.props;
  if (n.type === "Text") return typeof p.onPress === "function";
  return (
    p.accessible === true &&
    (typeof p.onClick === "function" || typeof p.onResponderRelease === "function")
  );
}

function liveOrAlert(n: TestInstance): boolean {
  const p = n.props;
  return (
    p.accessibilityLiveRegion === "polite" ||
    p.accessibilityLiveRegion === "assertive" ||
    p.accessibilityRole === "alert" ||
    p.role === "alert"
  );
}

function announced(n: TestInstance): boolean {
  for (let cur: TestInstance | null = n; cur; cur = cur.parent) if (liveOrAlert(cur)) return true;
  return false;
}

export const expectAccessible: ExpectAccessible = async (rendered) => {
  const violations: string[] = [];
  let sawHeading = false;
  let sawScreen = false;

  const visit = (n: TestInstance): void => {
    if (isHidden(n)) return;
    const p = n.props;
    const role = roleOf(n);
    const id = `${n.type}${p.testID ? `#${p.testID}` : ""}`;

    if (role === "header" || role === "heading") sawHeading = true;
    if (p.testID === "screen") sawScreen = true;

    const interactive =
      isTextInput(n) ||
      isSwitch(n) ||
      (role !== undefined && INTERACTIVE_ROLES.has(role)) ||
      isPressableHost(n);
    if (interactive) {
      if (!nameOf(n)) violations.push(`${id}: interactive element has no accessible name`);
      if (!role && !isTextInput(n) && !isSwitch(n)) {
        violations.push(`${id}: interactive element has no accessibilityRole`);
      }
      if (!isSwitch(n)) {
        const s = (StyleSheet.flatten(p.style) ?? {}) as Record<string, unknown>;
        const w = Number(s.minWidth ?? s.width ?? 0) + inset(p.hitSlop as Insets, "left", "right");
        const h =
          Number(s.minHeight ?? s.height ?? 0) + inset(p.hitSlop as Insets, "top", "bottom");
        if (h < MIN_TARGET || w < MIN_TARGET) {
          // Full-width controls have no min width of their own; only an explicit short height fails them.
          if (
            h < MIN_TARGET ||
            (w < MIN_TARGET && (s.minWidth !== undefined || s.width !== undefined))
          ) {
            violations.push(
              `${id}: touch target ${w} x ${h} is below ${MIN_TARGET} x ${MIN_TARGET}`,
            );
          }
        }
      }
    }

    if (p.allowFontScaling === false) violations.push(`${id}: allowFontScaling is false`);
    if (
      typeof p.maxFontSizeMultiplier === "number" &&
      p.maxFontSizeMultiplier > 0 &&
      p.maxFontSizeMultiplier < 2
    ) {
      violations.push(`${id}: maxFontSizeMultiplier ${p.maxFontSizeMultiplier} is below 2`);
    }

    if ((n.type === "Image" || role === "image") && p.accessible !== false) {
      const labelled = typeof (p.accessibilityLabel ?? p["aria-label"]) === "string";
      if (!labelled)
        violations.push(`${id}: image has no label and is not marked accessible={false}`);
    }

    const color = (StyleSheet.flatten(p.style) as { color?: unknown } | undefined)?.color;
    const looksLikeError =
      n.type === "Text" &&
      (String(p.testID ?? "").endsWith("-error") ||
        (typeof color === "string" && DANGER.has(color.toLowerCase()) && textOf(n).trim() !== ""));
    if (looksLikeError && !announced(n)) {
      violations.push(`${id}: error text is not announced (needs role alert or a live region)`);
    }

    for (const child of n.children) if (typeof child !== "string") visit(child);
  };

  for (const child of rendered.view.container.children) if (typeof child !== "string") visit(child);

  if (sawScreen && !sawHeading)
    violations.push('screen has no heading (accessibilityRole="header")');
  expect(violations).toEqual([]);
};
