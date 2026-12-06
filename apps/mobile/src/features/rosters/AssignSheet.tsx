import type { RosterTeam } from "@sm/contracts";
import { type ComponentRef, useRef } from "react";
import { Modal, ScrollView, View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { Button, Card, Heading, ListItem, makeStyles } from "@/ui";
import { ASSIGN } from "./wording";

const useStyles = makeStyles((t) => ({
  overlay: {
    flex: 1,
    backgroundColor: t.color.overlay,
    justifyContent: "flex-end" as const,
    alignItems: "center" as const,
    padding: t.space.lg,
  },
  box: { width: "100%" as const, maxWidth: t.layout.maxContentWidth, maxHeight: "80%" as const },
  actions: { gap: t.space.sm },
}));

function SheetBody({
  name,
  teams,
  onPick,
  onCancel,
  pending,
}: {
  name: string;
  teams: readonly RosterTeam[];
  pending: boolean;
  onPick: (teamId: string) => void;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  useInitialFocus(titleRef);
  return (
    <View style={styles.overlay} accessibilityViewIsModal testID="assign-sheet">
      <View style={styles.box}>
        <Card>
          <Heading ref={titleRef} level="heading" testID="assign-sheet-title">
            {ASSIGN.title(name)}
          </Heading>
          <ScrollView>
            <View style={styles.actions}>
              {teams.map((t) => (
                <ListItem
                  key={t.id}
                  testID={`assign-sheet-team-${t.id}`}
                  chevron={false}
                  title={ASSIGN.team(t.name, t.playerCount)}
                  onPress={() => {
                    // A second tap while the first save is in flight would be a second write, and a false conflict.
                    if (!pending) onPick(t.id);
                  }}
                />
              ))}
            </View>
          </ScrollView>
          <Button
            label={ASSIGN.cancel}
            variant="secondary"
            testID="assign-sheet-cancel"
            onPress={onCancel}
          />
        </Card>
      </View>
    </View>
  );
}

/**
 * The Assign sheet on the division page (US2-5): "Put <First Last> on", the division's active teams with their counts, Cancel.
 * Tapping a team saves at once (the caller's `onPick`). It is in the screen, not a route: opening and closing it never touches the
 * navigation stack. Focus starts on the title; the caller returns focus to the row's Assign when it closes.
 */
export function AssignSheet({
  visible,
  name,
  teams,
  onPick,
  onCancel,
  pending = false,
}: {
  visible: boolean;
  name: string;
  teams: readonly RosterTeam[];
  /** A save is in flight: the team rows ignore taps. */
  pending?: boolean;
  onPick: (teamId: string) => void;
  onCancel: () => void;
}) {
  if (!visible) return null;
  return (
    <Modal transparent animationType="slide" visible onRequestClose={onCancel}>
      <SheetBody name={name} teams={teams} pending={pending} onPick={onPick} onCancel={onCancel} />
    </Modal>
  );
}
