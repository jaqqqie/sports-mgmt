import type { NeedsYouSignUp } from "@sm/contracts";
import { type ComponentRef, type RefObject, useRef } from "react";
import { useWindowDimensions, View } from "react-native";
import { useNeedsYou } from "@/features/home/useNeedsYou";
import { NEEDS } from "@/features/home/wording";
import { Button, makeStyles, Text } from "@/ui";
import { ROW_MAX_FONT_SCALE, TRAILING_BELOW_FONT_SCALE } from "@/ui/Row";
import { MaxFontScaleContext } from "@/ui/Text";
import { signUpLine } from "./wording";

const useStyles = makeStyles((t) => ({
  row: { gap: t.space.sm },
  beside: { flexDirection: "row" as const, alignItems: "center" as const },
  text: { flex: 1, gap: t.space.xs },
}));

/** 016's open sign-ups that name this child (018 FR-007): the needs-you read, filtered; [] until it answers or when it fails. */
export function useChildSignUps(childId: string): NeedsYouSignUp[] {
  const query = useNeedsYou();
  return (query.data?.items ?? []).filter(
    (i): i is NeedsYouSignUp =>
      i.kind === "season_sign_up" && i.children.some((c) => c.id === childId),
  );
}

function SignUpRow({
  item,
  childId,
  onOpen,
}: {
  item: NeedsYouSignUp;
  childId: string;
  onOpen: (opener: RefObject<unknown>, code: string) => void;
}) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const ref = useRef<ComponentRef<typeof Button>>(null);
  const line = signUpLine(item.seasonName, item.closeDate);
  const name = item.children.find((c) => c.id === childId)?.name ?? "";
  return (
    <View
      testID={`child-signup-${item.seasonId}`}
      style={[styles.row, fontScale < TRAILING_BELOW_FONT_SCALE && styles.beside]}
    >
      <MaxFontScaleContext.Provider value={ROW_MAX_FONT_SCALE}>
        <View accessible accessibilityLabel={`${line}, ${item.orgName}`} style={styles.text}>
          <Text>{line}</Text>
          <Text variant="caption" tone="muted">
            {item.orgName}
          </Text>
        </View>
        <Button
          ref={ref}
          variant="secondary"
          label={NEEDS.signUpButton}
          accessibilityLabel={NEEDS.signUpSpoken(name, item.seasonName)}
          testID={`child-signup-action-${item.seasonId}`}
          onPress={() => onOpen(ref, item.code)}
        />
      </MaxFontScaleContext.Provider>
    </View>
  );
}

/** One row per open sign-up naming this child, each with an outline Sign up opening today's sign-up page over the child page. */
export function ChildSignUps({
  items,
  childId,
  onOpen,
}: {
  items: readonly NeedsYouSignUp[];
  childId: string;
  onOpen: (opener: RefObject<unknown>, code: string) => void;
}) {
  return (
    <>
      {items.map((item) => (
        <SignUpRow key={item.seasonId} item={item} childId={childId} onOpen={onOpen} />
      ))}
    </>
  );
}
