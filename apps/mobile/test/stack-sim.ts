/**
 * A small model of expo-router 58's stack, for tests that check where a sequence of navigation calls leaves the stack
 * (the jest router mock only records calls, so a test of the final route name alone can't tell a correct `dismissTo`
 * from one that replaced the current screen). Mirrors `react-navigation/routers/StackRouter.js`:
 *  - `push` adds a route; `replace` swaps the top; `back` and `dismiss` pop one; `dismissAll` keeps the first.
 *  - `dismissTo(href)` (POP_TO) pops to the nearest route of the same NAME (the file, not the params) from the top and
 *    gives it the new params; when no route of that name is in the stack it REPLACES THE CURRENT screen (a page that
 *    was never opened takes the place of the one the user is on). `crossTab` models a stack that is not the one the call
 *    came from (Teams, from Activity): its navigator gets NAVIGATE with `pop`, which pushes when the route is absent.
 * A route's name is its path with every id (a segment containing a digit) blanked, so "/staff/<adult>" and "/staff" differ.
 */
export type NavCall = { method: string; href: string | null };

const pathOf = (href: string): string => href.split("?")[0] ?? href;
export const routeName = (href: string): string =>
  pathOf(href)
    .split("/")
    .map((seg) => (/\d/.test(seg) ? "[]" : seg))
    .join("/");

export function applyNav(
  stack: readonly string[],
  calls: readonly NavCall[],
  { crossTab = false }: { crossTab?: boolean } = {},
): string[] {
  let s = [...stack];
  for (const { method, href } of calls) {
    if (method === "push" || method === "navigate") {
      if (href) s.push(href);
    } else if (method === "replace") {
      if (href) s = [...s.slice(0, -1), href];
    } else if (method === "back" || method === "dismiss") {
      s = s.slice(0, -1);
    } else if (method === "dismissAll") {
      s = s.slice(0, 1);
    } else if (method === "dismissTo" && href) {
      const name = routeName(href);
      const at = s.map(routeName).lastIndexOf(name);
      if (at >= 0) s = [...s.slice(0, at), href];
      else if (crossTab) s.push(href);
      else s = [...s.slice(0, -1), href];
    }
  }
  return s;
}

/** The query of a recorded href as params (path params are not in it; the test passes those). */
export function queryParams(href: string): Record<string, string> {
  const q = href.split("?")[1];
  return q ? Object.fromEntries(new URLSearchParams(q)) : {};
}
