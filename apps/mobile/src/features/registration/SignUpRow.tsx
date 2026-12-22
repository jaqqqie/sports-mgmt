import type { RegistrationRow } from "@sm/contracts";
import type { ComponentRef, Ref } from "react";
import { useWindowDimensions, View } from "react-native";
import { Avatar, Button, Icon, makeStyles, Tappable, Text, TRAILING_BELOW_FONT_SCALE } from "@/ui";
import { LIST } from "./wording";

/** Row text stops growing at 2x, as in every list. */
const MAX = 2;

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.sm,
    paddingHorizontal: t.space.lg,
    paddingVertical: t.space.sm,
  },
  stacked: { flexDirection: "column" as const, alignItems: "stretch" as const },
  line: { borderTopWidth: t.size.hairline, borderTopColor: t.color.statusNeutral },
  waiting: { backgroundColor: t.color.statusWarning },
  open: { flexGrow: 1, flexShrink: 1 },
  child: {
    minHeight: t.size.minTapTarget,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.md,
  },
  text: { flex: 1 },
  warning: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.xs },
}));

/**
 * One child on the Sign-ups list (039, H-3): the name, the grade, "Outside range" and the team. A child who still needs a team or a
 * division is tinted, says so with the warning triangle, and has "Place" beside it when `onPlace` is given.
 */
export function SignUpRow({
  row,
  needsDivision,
  first,
  onOpen,
  onPlace,
  ref,
  placeRef,
}: {
  row: RegistrationRow;
  needsDivision: boolean;
  first: boolean;
  onOpen: () => void;
  onPlace: (() => void) | undefined;
  ref: Ref<ComponentRef<typeof Tappable>>;
  placeRef: Ref<ComponentRef<typeof Button>>;
}) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const name = `${row.child.firstName} ${row.child.lastName}`;
  const warning = needsDivision ? LIST.noDivision : row.team === null ? LIST.noTeam : null;
  const detail = LIST.detail(row.grade, row.outsideRange, row.team?.name ?? null);
  return (
    <View
      style={[
        styles.row,
        !first && styles.line,
        warning !== null && styles.waiting,
        onPlace && fontScale >= TRAILING_BELOW_FONT_SCALE && styles.stacked,
      ]}
    >
      <View style={styles.open}>
        <Tappable
          ref={ref}
          testID="registrations-row"
          label={[name, warning, detail].filter(Boolean).join(", ")}
          onPress={onOpen}
        >
          <View style={styles.child}>
            <Avatar
              small="quiet"
              label={name}
              initials={`${row.child.firstName.slice(0, 1)}${row.child.lastName.slice(0, 1)}`}
            />
            <View style={styles.text}>
              <Text variant="label" maxFontSizeMultiplier={MAX}>
                {name}
              </Text>
              {warning ? (
                <View style={styles.warning}>
                  <Icon name="changed" small color="onStatusWarning" />
                  <Text
                    variant="caption"
                    strong
                    color="onStatusWarning"
                    maxFontSizeMultiplier={MAX}
                  >
                    {warning}
                  </Text>
                </View>
              ) : null}
              <Text variant="caption" tone="muted" maxFontSizeMultiplier={MAX}>
                {detail}
              </Text>
            </View>
            {onPlace ? null : <Icon name="chevron" tone="muted" />}
          </View>
        </Tappable>
      </View>
      {onPlace ? (
        <Button
          ref={placeRef}
          label={LIST.place}
          accessibilityLabel={LIST.placeLabel(name)}
          testID={`registrations-place-${row.id}`}
          onPress={onPlace}
        />
      ) : null}
    </View>
  );
}
