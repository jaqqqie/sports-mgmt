import type { LeagueSummary } from "@sm/contracts";
import { type ComponentRef, type RefObject, useRef } from "react";
import { View } from "react-native";
import { LEAGUE } from "@/features/admin/wording";
import { LoadError } from "@/features/common/errors";
import { Card, Heading, makeStyles, Placeholder, Row } from "@/ui";
import { type Go, to } from "./nav";
import type { ManageOrg } from "./useManageData";
import { ORG_CARD, spoken } from "./wording";

const useStyles = makeStyles((t) => ({ block: { gap: t.space.md } }));

type RowRef = RefObject<ComponentRef<typeof Row> | null>;

function useRowRefs() {
  const refs = useRef(new Map<string, RowRef>());
  return (key: string): RowRef => {
    let ref = refs.current.get(key);
    if (!ref) {
      ref = { current: null };
      refs.current.set(key, ref);
    }
    return ref;
  };
}

/**
 * One org (020 US1 AS-4): a card headed by its name with Seasons & teams ("2 seasons", today's org page), Staff ("12 people", today's
 * Staff page; `staff.read`) and Admins ("3 admins", the org page at its Admins card; `staff.read`). A count shows once its read has
 * answered; a failed staff read hides the Staff count, not the row. Spoken names carry the org, so two orgs' rows differ.
 */
function OrgCard({ org, go, refFor }: { org: ManageOrg; go: Go; refFor: (key: string) => RowRef }) {
  const { summary, detail, staff } = org;
  const id = summary.id;
  const can = (p: (typeof summary.permissions)[number]) =>
    (detail.data?.permissions ?? summary.permissions).includes(p);
  const seasons = detail.data?.seasons.items.length;
  const admins = detail.data?.admins.length;
  const people = staff?.data?.people.length;
  const row = (
    key: "seasons" | "staff" | "admins",
    title: string,
    count: string | undefined,
    href: ReturnType<typeof to.org>,
  ) => {
    const ref = refFor(`${key}-${id}`);
    return (
      <Row
        ref={ref}
        testID={`manage-org-${key}-${id}`}
        title={title}
        subtitle={count}
        accessibilityLabel={spoken(title, summary.name, count)}
        onPress={() => go(ref as RefObject<unknown>, href)}
      />
    );
  };
  return (
    <Card testID={`manage-org-${id}`}>
      <Heading level="heading" testID={`manage-org-name-${id}`}>
        {summary.name}
      </Heading>
      {detail.isError ? (
        <LoadError error={detail.error} onRetry={() => void detail.refetch()} />
      ) : null}
      {can("season_setup.read")
        ? row(
            "seasons",
            ORG_CARD.seasons,
            seasons === undefined ? undefined : ORG_CARD.seasonCount(seasons),
            to.org(id),
          )
        : null}
      {can("staff.read")
        ? row(
            "staff",
            ORG_CARD.staff,
            people === undefined ? undefined : ORG_CARD.peopleCount(people),
            to.staff(id),
          )
        : null}
      {can("staff.read")
        ? row(
            "admins",
            ORG_CARD.admins,
            admins === undefined ? undefined : ORG_CARD.adminCount(admins),
            to.org(id, "admins"),
          )
        : null}
    </Card>
  );
}

/**
 * The org part of the Manage root (020 US1 AS-4): one row per league (today's second line, the league page), then one card per org,
 * each in name order. The placeholder while the two lists load; the error box with Try again when either failed.
 */
export function OrgSection({
  orgs,
  leagues,
  pending,
  failed,
  onRetry,
  go,
}: {
  orgs: readonly ManageOrg[];
  leagues: readonly LeagueSummary[];
  pending: boolean;
  failed: unknown;
  onRetry: () => void;
  go: Go;
}) {
  const styles = useStyles();
  const refFor = useRowRefs();
  if (pending) return <Placeholder />;
  return (
    <View testID="manage-orgs" style={styles.block}>
      {failed ? <LoadError error={failed} onRetry={onRetry} /> : null}
      {leagues.map((l) => {
        const ref = refFor(`league-${l.id}`);
        return (
          <Row
            key={l.id}
            ref={ref}
            testID={`manage-league-${l.id}`}
            title={l.name}
            subtitle={LEAGUE.rowSecondLine(l.roleLabels, l.memberOrgCount)}
            onPress={() => go(ref as RefObject<unknown>, to.league(l.id))}
          />
        );
      })}
      {orgs.map((o) => (
        <OrgCard key={o.summary.id} org={o} go={go} refFor={refFor} />
      ))}
    </View>
  );
}
