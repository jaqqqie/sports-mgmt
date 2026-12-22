import { useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { View } from "react-native";
import { focusNode } from "@/a11y/focus";
import { Icon, makeStyles, Tappable, Text } from "@/ui";
import { chooseSeason } from "./choice";
import { SeasonPicker } from "./SeasonPicker";
import { useTabPage } from "./tabPage";
import { tabsFor } from "./tabs";
import { useAdminData } from "./useAdminData";
import { ADMIN } from "./wording";

const useStyles = makeStyles((t) => ({
  row: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.sm },
  season: { flexShrink: 1, flexDirection: "row" as const, alignItems: "center" as const },
  names: { flexShrink: 1 },
  // A long season name wraps inside its button; the way out always keeps its room.
  button: { flexShrink: 1 },
  end: { marginLeft: "auto" as const },
  exit: {
    minHeight: t.size.minTapTarget,
    paddingHorizontal: t.space.md,
    borderRadius: t.radius.full,
    backgroundColor: t.color.emphasis,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.xs,
  },
}));

/** "Admin ✕": back to Home and the family's tabs. */
export function LeaveAdmin() {
  const router = useRouter();
  const styles = useStyles();
  return (
    <Tappable
      label={ADMIN.leave}
      testID="admin-leave"
      onPress={() => {
        // Switch tabs, then pop that stack to its root (as Home's "Full schedule" does).
        router.navigate("/(tabs)/home");
        router.dismissAll();
      }}
    >
      <View style={styles.exit}>
        <Text variant="label" color="onEmphasis" maxFontSizeMultiplier={2}>
          {ADMIN.label}
        </Text>
        <Icon name="close" color="onEmphasis" />
      </View>
    </Tappable>
  );
}

/**
 * The top row of each admin tab's first page (038 A1, A5): the season button and the way out. `pageSeason`: the name of the season the
 * page itself shows, which may be an archived one that is not the choice.
 */
export function AdminHeader({ pageSeason }: { pageSeason?: string | undefined }) {
  const styles = useStyles();
  const router = useRouter();
  const tab = useTabPage();
  const data = useAdminData();
  const [open, setOpen] = useState(false);
  const button = useRef<ComponentRef<typeof Tappable>>(null);
  const { choice, org } = data;
  const seasonName = pageSeason ?? data.card?.name ?? data.season.data?.name;
  // "No season yet" only when the club's list says so; while it loads or after it failed, the club's name.
  const none = data.clubs.find((c) => c.org.id === choice?.orgId)?.seasons?.length === 0;
  const name = seasonName ?? (none ? ADMIN.noSeason : (org?.name ?? ""));
  const several = data.clubs.length > 1 && name !== org?.name;

  const pick = (orgId: string, seasonId: string | null) => {
    setOpen(false);
    chooseSeason(orgId, seasonId);
    if (tab === null || tab === "season") return;
    const permissions = data.clubs.find((c) => c.org.id === orgId)?.org.permissions ?? [];
    // The chosen club may not let this adult read this tab: then its Season screen.
    if (!tabsFor(permissions, { orgId, seasonId }).some((t) => t.tab === tab)) router.dismissAll();
    else router.setParams(tab === "people" ? { orgId } : { orgId, seasonId: seasonId ?? "" });
  };

  return (
    <View style={styles.row}>
      {choice && org ? (
        <View style={styles.button}>
          <Tappable
            ref={button}
            look="chip"
            label={ADMIN.change(several ? `${name}, ${org.name}` : name)}
            testID="admin-season-button"
            onPress={() => setOpen(true)}
          >
            <View style={styles.season}>
              <View style={styles.names}>
                <Text variant="label">{name}</Text>
                {several ? (
                  <Text variant="caption" tone="muted">
                    {org.name}
                  </Text>
                ) : null}
              </View>
              <Icon name="down" />
            </View>
          </Tappable>
        </View>
      ) : null}
      <View style={styles.end}>
        <LeaveAdmin />
      </View>
      {open ? (
        <SeasonPicker
          data={data}
          onPick={pick}
          onClose={() => {
            setOpen(false);
            focusNode(button.current);
          }}
          onOpenPage={(href) => {
            setOpen(false);
            router.push(href as never);
          }}
        />
      ) : null}
    </View>
  );
}
