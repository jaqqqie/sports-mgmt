import { type ComponentRef, useRef } from "react";
import { View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { LoadError } from "@/features/common/errors";
import { type Href, to } from "@/features/manage/nav";
import { Button, Heading, Icon, makeStyles, Placeholder, Row, Sheet, Text } from "@/ui";
import type { AdminData } from "./useAdminData";
import { ADMIN, seasonLine } from "./wording";

const useStyles = makeStyles((t) => ({ group: { gap: t.space.sm } }));

/**
 * "Change season" (038 A5): every unarchived season under its club, a club with none included, then the leagues, then New season for
 * each club where the adult may make one. A club whose read failed shows its own error box.
 */
export function SeasonPicker({
  data,
  onPick,
  onClose,
  onOpenPage,
}: {
  data: AdminData;
  onPick: (orgId: string, seasonId: string | null) => void;
  onClose: () => void;
  onOpenPage: (href: Href) => void;
}) {
  const styles = useStyles();
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  useInitialFocus(headingRef);
  const { choice, clubs, details, leagueList } = data;
  const makers = clubs.filter((c) => c.org.permissions.includes("season_setup.manage"));
  return (
    <Sheet testID="admin-season-sheet" tone="page" onClose={onClose}>
      <Heading ref={headingRef}>{ADMIN.chooseTitle}</Heading>
      {clubs.map(({ org, seasons }, i) => {
        const detail = details[i];
        const today = detail?.data?.seasons.today ?? "";
        return (
          <View key={org.id} style={styles.group}>
            <Heading level="heading">{org.name}</Heading>
            {seasons?.map((s) => {
              const on = choice?.seasonId === s.id;
              return (
                <Row
                  key={s.id}
                  testID={`admin-season-option-${s.id}`}
                  title={s.name}
                  subtitle={seasonLine({ ...s, today })}
                  chevron={false}
                  selected={on}
                  {...(on ? { trailing: <Icon name="check" /> } : {})}
                  onPress={() => onPick(org.id, s.id)}
                />
              );
            })}
            {seasons?.length === 0 ? (
              choice?.orgId === org.id ? (
                <Text tone="muted">{ADMIN.noSeason}</Text>
              ) : (
                <Row
                  testID={`admin-club-option-${org.id}`}
                  title={ADMIN.noSeason}
                  accessibilityLabel={`${org.name}, ${ADMIN.noSeason}`}
                  chevron={false}
                  onPress={() => onPick(org.id, null)}
                />
              )
            ) : null}
            {seasons === undefined ? (
              detail?.isError ? (
                <LoadError error={detail.error} onRetry={() => void detail.refetch()} />
              ) : (
                <Placeholder />
              )
            ) : null}
          </View>
        );
      })}
      {data.hasLeagues ? (
        <View style={styles.group}>
          <Heading level="heading">{ADMIN.leagues}</Heading>
          {data.leagues.isError ? (
            <LoadError error={data.leagues.error} onRetry={() => void data.leagues.refetch()} />
          ) : null}
          {data.leagues.isPending ? <Placeholder /> : null}
          {leagueList.map((l) => (
            <Row
              key={l.id}
              testID={`admin-league-option-${l.id}`}
              title={l.name}
              subtitle={ADMIN.leaguePage}
              onPress={() => onOpenPage(to.league(l.id))}
            />
          ))}
        </View>
      ) : null}
      {makers.map(({ org }) => (
        <Button
          key={org.id}
          variant="secondary"
          testID={`admin-new-season-${org.id}`}
          label={makers.length > 1 ? ADMIN.newSeasonFor(org.name) : ADMIN.newSeason}
          onPress={() => onOpenPage(to.newSeason(org.id))}
        />
      ))}
    </Sheet>
  );
}
