import type { OrgDetail } from "@sm/contracts";
import { statusLabel } from "@sm/domain";
import { View } from "react-native";
import { Button, Card, EmptyState, Heading, makeStyles, Row } from "@/ui";
import { seasonTone } from "./statusTone";
import { CARD, formatDateRange, SPORT_LABELS } from "./wording";

const useStyles = makeStyles((t) => ({ list: { gap: t.space.sm } }));

export type SeasonsCardNav = {
  openSeason: (seasonId: string) => void;
  newSeason: () => void;
  openArchived: () => void;
};

/**
 * The Seasons card of the org page (SI-1: after the backup-admin prompt, before Admins): one row per season
 * that is not archived (the API already ordered them: current, upcoming, ended), status as text, and the
 * New season button (only with `season_setup.manage`). "Archived seasons (n)" opens the archive list.
 */
export function SeasonsCard({
  seasons,
  go,
  canCreate = true,
}: {
  seasons: OrgDetail["seasons"];
  go: SeasonsCardNav;
  /** `season_setup.manage` (007 FR-005): office staff read seasons and cannot add one. */
  canCreate?: boolean;
}) {
  const styles = useStyles();
  return (
    <Card testID="org-seasons-card">
      <Heading level="heading">{CARD.title}</Heading>
      {seasons.items.length === 0 ? (
        <EmptyState
          testID="org-seasons-empty"
          title={CARD.empty}
          body="Add a season to start registration and teams."
        />
      ) : (
        <View style={styles.list}>
          {seasons.items.map((s) => {
            const status = statusLabel(s.status, s.endDate);
            const detail = [
              SPORT_LABELS[s.sport],
              formatDateRange(s.startDate, s.endDate),
              CARD.divisionCount(s.divisionCount),
            ].join(" · ");
            return (
              <Row
                key={s.id}
                testID="org-season-row"
                title={s.name}
                subtitle={detail}
                accessibilityLabel={`${s.name}, ${SPORT_LABELS[s.sport]}, ${formatDateRange(s.startDate, s.endDate)}, ${status}, ${CARD.divisionCount(s.divisionCount)}`}
                status={{ tone: seasonTone(s.status), text: status, testID: "org-season-status" }}
                onPress={() => go.openSeason(s.id)}
              />
            );
          })}
        </View>
      )}
      {canCreate ? (
        <Button label={CARD.newSeason} testID="org-season-new" onPress={go.newSeason} />
      ) : null}
      {seasons.archivedCount > 0 ? (
        <Row
          testID="org-seasons-archived-row"
          title={CARD.archived(seasons.archivedCount)}
          onPress={go.openArchived}
        />
      ) : null}
    </Card>
  );
}
