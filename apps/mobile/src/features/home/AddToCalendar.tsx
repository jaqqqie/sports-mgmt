import { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import { announce } from "@/a11y/announce";
import { currentAdultId } from "@/auth/session";
import { Button, ConfirmDialog, makeStyles, Text } from "@/ui";
import type { FamilyEvent } from "./familyApi";
import { addToPhoneCalendar } from "./phoneCalendar";
import { CALENDAR } from "./wording";

const useStyles = makeStyles((t) => ({
  root: { gap: t.space.sm },
}));

type Phase = "idle" | "getting" | "asking" | "adding";
type Outcome = { kind: "result"; text: string } | { kind: "denied" } | { kind: "failed" } | null;

/**
 * "Add these to my phone's calendar" (spec US2): `events` are the shown scope's upcoming, not cancelled events (List: all that match
 * the chip; Month: the shown month's). When `complete` is false more pages are needed first: the button asks for them (`onNeedAll`),
 * says "Getting events…", and asks the question once they are in. Hidden when there is nothing to add.
 */
export function AddToCalendar({
  events,
  complete,
  failed,
  onNeedAll,
}: {
  events: readonly FamilyEvent[];
  complete: boolean;
  /** A page needed for `complete` failed (the screen shows its Try again). */
  failed: boolean;
  /** List only: read every page (true) while "Getting events…", stop (false) after. */
  onNeedAll?: (all: boolean) => void;
}) {
  const styles = useStyles();
  const [phase, setPhase] = useState<Phase>("idle");
  const [outcome, setOutcome] = useState<Outcome>(null);

  useEffect(() => {
    if (phase !== "getting") return;
    if (failed) {
      onNeedAll?.(false);
      setPhase("idle");
      setOutcome({ kind: "failed" });
      announce(CALENDAR.failed);
    } else if (complete) {
      onNeedAll?.(false);
      if (events.length > 0) setPhase("asking");
      else {
        setPhase("idle");
        setOutcome({ kind: "result", text: CALENDAR.nothing });
        announce(CALENDAR.nothing);
      }
    }
  }, [phase, failed, complete, events.length, onNeedAll]);

  if (phase === "idle" && complete && events.length === 0 && outcome === null) return null;

  const start = () => {
    setOutcome(null);
    if (complete) setPhase("asking");
    else {
      onNeedAll?.(true);
      setPhase("getting");
    }
  };
  const add = async () => {
    setPhase("adding");
    try {
      const adult = await currentAdultId();
      if (!adult) throw new Error("no adult signed in");
      const r = await addToPhoneCalendar(adult, events);
      if ("denied" in r) {
        setOutcome({ kind: "denied" });
        announce(CALENDAR.denied);
      } else {
        const text = CALENDAR.added(r.added, r.already);
        setOutcome({ kind: "result", text });
        announce(text);
      }
    } catch {
      setOutcome({ kind: "failed" });
      announce(CALENDAR.failed);
    }
    setPhase("idle");
  };

  return (
    <View style={styles.root}>
      {events.length > 0 || !complete ? (
        <Button
          label={phase === "getting" ? CALENDAR.getting : CALENDAR.link}
          variant="secondary"
          loading={phase === "getting" || phase === "adding"}
          disabled={phase !== "idle"}
          onPress={start}
          testID="schedule-add-calendar"
        />
      ) : null}
      {outcome?.kind === "result" ? (
        <View testID="schedule-add-calendar-result">
          <Text tone="muted">{outcome.text}</Text>
        </View>
      ) : null}
      {outcome?.kind === "failed" ? (
        <View testID="schedule-add-calendar-failed">
          <Text tone="muted">{CALENDAR.failed}</Text>
        </View>
      ) : null}
      {outcome?.kind === "denied" ? (
        <View testID="schedule-add-calendar-denied" style={styles.root}>
          <Text>{CALENDAR.denied}</Text>
          <Button
            label={CALENDAR.openSettings}
            variant="secondary"
            onPress={() => void Linking.openSettings()}
            testID="schedule-add-calendar-settings"
          />
        </View>
      ) : null}
      <ConfirmDialog
        visible={phase === "asking"}
        title={CALENDAR.question(events.length)}
        message={CALENDAR.body}
        confirmLabel={CALENDAR.add}
        cancelLabel={CALENDAR.cancel}
        onConfirm={() => void add()}
        onCancel={() => setPhase("idle")}
        testIDPrefix="schedule-add-calendar"
      />
    </View>
  );
}
