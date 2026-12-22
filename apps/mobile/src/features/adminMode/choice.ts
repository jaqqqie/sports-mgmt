import type { OrgDetail, OrgSummary, SeasonCard } from "@sm/contracts";
import { useSyncExternalStore } from "react";

/** The season admin mode shows (038 A5). `seasonId` null: a club with no season yet. */
export type Choice = { orgId: string; seasonId: string | null };

/** One club with its unarchived seasons, as the season button's list shows them. `seasons` undefined: not read (yet). */
export type Club = {
  org: OrgSummary;
  seasons: OrgDetail["seasons"]["items"] | undefined;
};

let chosen: Choice | null = null;
const listeners = new Set<() => void>();
const say = () => {
  for (const l of listeners) l();
};

/** Remembered until the app closes. Checked against what the adult can read each time it is used, so a stale one is harmless. */
export function chooseSeason(orgId: string, seasonId: string | null): void {
  chosen = { orgId, seasonId };
  say();
}
/** Tests only: a fresh start of the app. */
export function forgetChoice(): void {
  chosen = null;
  say();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const read = () => chosen;
export const useChosen = (): Choice | null => useSyncExternalStore(subscribe, read, read);

/** The season shown first: one going on now, else the next to start, else the last to end (across clubs; ties in club order). */
function first(clubs: readonly Club[]): Choice | null {
  const all = clubs.flatMap((c) => (c.seasons ?? []).map((s) => ({ orgId: c.org.id, s })));
  const best = (status: SeasonCard["status"], better: (a: SeasonCard, b: SeasonCard) => boolean) =>
    all
      .filter((x) => x.s.status === status)
      .reduce<(typeof all)[number] | null>((m, x) => (m && !better(x.s, m.s) ? m : x), null);
  const pick =
    best("current", () => false) ??
    best("upcoming", (a, b) => a.startDate < b.startDate) ??
    best("ended", (a, b) => a.endDate > b.endDate);
  if (pick) return { orgId: pick.orgId, seasonId: pick.s.id };
  const club = clubs[0];
  return club ? { orgId: club.org.id, seasonId: null } : null;
}

/** What to show: the adult's choice while it still exists, else the first. A deleted or archived season falls back within its club. */
export function resolveChoice(clubs: readonly Club[], wanted: Choice | null): Choice | null {
  const club = wanted && clubs.find((c) => c.org.id === wanted.orgId);
  if (!club) return first(clubs);
  const seasons = club.seasons;
  // Not read yet: hold on to the choice rather than jump to another season and back.
  if (seasons === undefined) return wanted;
  if (seasons.some((s) => s.id === wanted.seasonId)) return wanted;
  return first([club]);
}
