import { useQuery } from "@tanstack/react-query";
import { Stack, useIsFocused } from "expo-router";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { AdminGate } from "@/features/admin/AdminGate";
import { ManageWaiting } from "@/features/coach/ManageRoot";
import { TeamsGate } from "@/features/coach/TeamsGate";
import { retryTransient } from "@/features/common/errors";
import { useStackScreenOptions } from "@/ui";

/** Link-opened routes get the Manage root underneath, so Back works. */
export const unstable_settings = { initialRouteName: "index" };

/** Tells `ManageGate` that its gate has let the page through (the gate renders this only then). */
function Opened({ onOpen, children }: { onOpen: () => void; children: ReactNode }) {
  useEffect(onOpen, [onOpen]);
  return <>{children}</>;
}

/**
 * Which gate stands in front of one Manage page (015, FR-010, research R2). `route.name` is the page's path inside this layout
 * (`index`, `orgs`, `teams/[teamId]/index`, `[orgId]/index`):
 *  - `teams/**`: `TeamsGate`, the staff-alerts ask (a coach's pages);
 *  - the root (020: one Manage root): `TeamsGate` for an adult with teams, else `AdminGate`;
 *  - everything else, `orgs` included: `AdminGate`, the two-step check.
 * Each page wears its own gate, so a gated page is a pushed page with Back, and My teams never meets the check. Once the check is
 * passed its state is shared (the `mfa` query), so a later gated page opens at once.
 *
 * One gate at a time: a link, notice or push to a deep page keeps the root mounted underneath it, and two gates would run two checks
 * (two passkey prompts) and two notification asks. A page that is not in front and has not let its page through has no gate mounted at
 * all; it mounts one when it comes to the front, which reads the shared `mfa` query and the answers kept on the phone (not state kept
 * by an earlier gate), so a passed check or an answered ask never comes back on Back. A page that has opened keeps its gate and page.
 */
function ManageGate({ name, children }: { name: string; children: ReactNode }) {
  const focused = useIsFocused();
  const [opened, setOpened] = useState(false);
  const markOpened = useCallback(() => setOpened(true), []);
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me, retry: retryTransient });
  if (!focused && !opened) return null;
  const page = <Opened onOpen={markOpened}>{children}</Opened>;
  if (name === "teams" || name.startsWith("teams/")) return <TeamsGate>{page}</TeamsGate>;
  if (name === "index") {
    // Wait for `me`: the root's gate depends on whether the adult has teams.
    if (!me.data)
      return (
        <ManageWaiting error={me.error} failed={me.isError} onRetry={() => void me.refetch()} />
      );
    return me.data.teams.count > 0 ? <TeamsGate>{page}</TeamsGate> : <AdminGate>{page}</AdminGate>;
  }
  return <AdminGate root={false}>{page}</AdminGate>;
}

/**
 * The Manage tab's own stack (the folder is still `admin`, ADR 0021): the gate is picked per page by `screenLayout`
 * (`ManageGate`), never one gate around the whole stack. Tab switching keeps the stack; re-pressing the tab pops it to its root.
 */
export default function AdminLayout() {
  return (
    <Stack
      screenOptions={useStackScreenOptions()}
      screenLayout={({ children, route }) => <ManageGate name={route.name}>{children}</ManageGate>}
    >
      {/* The root draws its own title and status-bar spacer; without this the header shows the route name ("index"). */}
      <Stack.Screen name="index" options={{ headerShown: false }} />
      {/* Today's Admin root for an admin whose check is not fresh (the root's "Organizations and leagues"): a pushed page with Back. */}
      <Stack.Screen name="orgs" options={{ title: "" }} />
      <Stack.Screen name="teams/[teamId]/index" options={{ title: "" }} />
      {/* A team card's Chat on the Manage root (020): today's room, its own header. */}
      <Stack.Screen name="teams/[teamId]/chat" options={{ title: "" }} />
      {/* Add practice and Edit event (011) cover the team page and the event page: full-screen forms whose Cancel closes them with `back()`. */}
      <Stack.Screen
        name="teams/[teamId]/add-practice"
        options={{ presentation: "fullScreenModal" }}
      />
      <Stack.Screen
        name="teams/[teamId]/events/[eventId]/edit"
        options={{ presentation: "fullScreenModal" }}
      />
      {/* The Open registration / Change close date sheet is modal from the start (as Kids' sheets: switching a pushed screen to
            `modal` from inside the screen crashed the app, T035). */}
      <Stack.Screen
        name="[orgId]/seasons/[seasonId]/registration"
        options={{ presentation: "modal" }}
      />
      {/* Add players (010) covers the team page: a full-screen picker whose Cancel closes it with `back()`. */}
      <Stack.Screen
        name="[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-players"
        options={{ presentation: "fullScreenModal" }}
      />
      {/* Add event and Edit event (011): full-screen forms over the team page and the event page; Cancel closes them with `back()`. */}
      <Stack.Screen
        name="[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-event"
        options={{ presentation: "fullScreenModal" }}
      />
      <Stack.Screen
        name="[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/events/[eventId]/edit"
        options={{ presentation: "fullScreenModal" }}
      />
    </Stack>
  );
}
