import type { ClubSummary } from "@sm/contracts";
import { useRouter } from "expo-router";
import type { useOpeners } from "@/features/home/useOpeners";
import { ListCard, ListRow } from "@/ui";
import { FIND, placeLine } from "./wording";

/** Public clubs and leagues as one white card: the search results, and a league's clubs. */
export function ClubRows({
  items,
  openers,
}: {
  items: readonly ClubSummary[];
  openers: ReturnType<typeof useOpeners>;
}) {
  const router = useRouter();
  return (
    <ListCard testID="club-rows">
      {items.map((c) => (
        <ListRow
          key={c.id}
          ref={openers.refFor(c.id)}
          testID={`club-row-${c.id}`}
          title={c.name}
          details={[placeLine(c), c.openSeasonCount === 0 ? FIND.noSignUps : null]}
          positive={c.openSeasonCount === 0 ? null : FIND.open(c.openSeasonCount)}
          onPress={() => {
            openers.opened(c.id);
            router.push(
              c.kind === "org"
                ? { pathname: "/(tabs)/kids/clubs/[orgId]", params: { orgId: c.id } }
                : { pathname: "/(tabs)/kids/leagues/[leagueId]", params: { leagueId: c.id } },
            );
          }}
        />
      ))}
    </ListCard>
  );
}
