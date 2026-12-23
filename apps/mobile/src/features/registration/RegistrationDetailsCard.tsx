import type { PrivateDetails, RegistrationDetail, RegistrationDetails } from "@sm/contracts";
import { PRIVATE_ITEMS, type PrivateItem } from "@sm/domain";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, View } from "react-native";
import { describeError } from "@/features/common/errors";
import { Button, Card, Heading, makeStyles, Text } from "@/ui";
import { summaryOf } from "./detailsModel";
import {
  ADMIN_DETAILS,
  ANSWER_LABELS,
  DETAILS,
  ITEM_LABELS,
  SIZE_LABELS,
  VOLUNTEER_LABELS,
} from "./detailsWording";
import { registrationApi } from "./registrationApi";

const useStyles = makeStyles((t) => ({ row: { gap: t.space.xs } }));

/** The items each answer belongs to, in the order shown. */
const ANSWERS = [
  ["jersey", "jersey"],
  ["pants", "pants"],
  ["helmet", "headIn"],
  ["height_weight", "heightIn"],
  ["height_weight", "weightLb"],
  ["tshirt", "tshirt"],
  ["shorts", "shorts"],
  ["tackle", "tackleSeasons"],
  ["jersey_numbers", "jerseyNumbers"],
  ["volunteer", "volunteer"],
  ["siblings", "siblingsTogether"],
] as const;

function answerText(a: RegistrationDetails["answers"], key: (typeof ANSWERS)[number][1]): string {
  switch (key) {
    case "jersey":
    case "pants":
    case "tshirt":
    case "shorts": {
      const size = a[key];
      return size ? SIZE_LABELS[size] : DETAILS.notGiven;
    }
    case "heightIn":
      return a.heightIn === null
        ? DETAILS.notGiven
        : `${Math.floor(a.heightIn / 12)} ft ${a.heightIn % 12} in`;
    case "weightLb":
      return a.weightLb === null ? DETAILS.notGiven : `${a.weightLb} lb`;
    case "jerseyNumbers":
      return a.jerseyNumbers?.join(", ") ?? DETAILS.notGiven;
    case "volunteer":
      return a.volunteer?.length
        ? a.volunteer.map((v) => VOLUNTEER_LABELS[v]).join(", ")
        : DETAILS.notGiven;
    case "siblingsTogether":
      return a.siblingsTogether === null ? DETAILS.notGiven : a.siblingsTogether ? "Yes" : "No";
    default:
      return a[key]?.toString() ?? DETAILS.notGiven;
  }
}

/**
 * What this family shared at this sign-up (047, A5, A6). Private items take one more tap, and each opening is recorded. Their
 * values live in this component's state alone: never a cache or storage, and gone on leaving the page or the app.
 */
export function RegistrationDetailsCard({
  orgId,
  seasonId,
  registration: r,
}: {
  orgId: string;
  seasonId: string;
  registration: RegistrationDetail;
}) {
  const styles = useStyles();
  const details = r.details;
  const [opened, setOpened] = useState<PrivateDetails | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // Bumped whenever the values are dropped: an answer still on its way is dropped too.
  const generation = useRef(0);
  const drop = useCallback(() => {
    generation.current += 1;
    setOpened(null);
    setOpening(false);
    setError(null);
  }, []);
  useFocusEffect(useCallback(() => drop, [drop]));
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") drop();
    });
    return () => sub.remove();
  }, [drop]);

  if (!details) return null;

  const open = async () => {
    const mine = ++generation.current;
    setOpening(true);
    setError(null);
    try {
      const got = await registrationApi.openPrivate(orgId, seasonId, r.id);
      if (mine === generation.current) setOpened(got);
    } catch (e) {
      if (mine === generation.current) setError(e);
    } finally {
      if (mine === generation.current) setOpening(false);
    }
  };

  const shared = (i: string) => (details.shared as readonly string[]).includes(i);
  const hidden = (i: string) => (details.hidden as readonly string[]).includes(i);
  const line = (key: string, label: string, value: string) => (
    <View key={key} style={styles.row} testID={`registration-answer-${key}`}>
      <Text variant="label">{label}</Text>
      <Text>{value}</Text>
    </View>
  );
  const contact = (item: "contact_1" | "contact_2") => {
    const value = details.contacts[item];
    return line(item, ITEM_LABELS[item], value ? summaryOf(item, value) : DETAILS.notGiven);
  };
  const privateText = (item: PrivateItem, values: PrivateDetails): string => {
    const value = values[item];
    return value ? summaryOf(item, value) : DETAILS.notGiven;
  };

  const privates = PRIVATE_ITEMS.filter((i) => shared(i) || hidden(i));
  const given = (i: PrivateItem) => details.given.includes(i);
  const closed = privates.filter((i) => given(i) && !hidden(i));
  return (
    <Card testID="registration-details">
      <Heading level="heading">{ADMIN_DETAILS.title}</Heading>
      {details.addressWithheld ? (
        <Text tone="danger" accessibilityRole="alert" testID="registration-address-withheld">
          {ADMIN_DETAILS.withheld}
        </Text>
      ) : null}
      {shared("contact_1") ? contact("contact_1") : null}
      {shared("contact_2") ? contact("contact_2") : null}
      {shared("school") || hidden("school")
        ? line(
            "school",
            ITEM_LABELS.school,
            hidden("school")
              ? ADMIN_DETAILS.hiddenFromYou(details.hiddenBy)
              : details.school
                ? summaryOf("school", details.school)
                : DETAILS.notGiven,
          )
        : null}
      {ANSWERS.filter(([item]) => shared(item)).map(([, key]) =>
        line(key, ANSWER_LABELS[key], answerText(details.answers, key)),
      )}
      {privates.map((item) => {
        const label = ADMIN_DETAILS.private[item];
        if (hidden(item)) return line(item, label, ADMIN_DETAILS.hiddenFromYou(details.hiddenBy));
        if (!given(item)) return line(item, label, DETAILS.notGiven);
        return opened ? line(item, label, privateText(item, opened)) : null;
      })}
      {!opened && closed.length > 0 && r.can.openPrivate ? (
        <>
          <Text tone="muted" testID="registration-private-note">
            {ADMIN_DETAILS.openNote(closed.map((i) => ADMIN_DETAILS.private[i]))}
          </Text>
          <Button
            variant="secondary"
            label={ADMIN_DETAILS.open}
            testID="registration-private-open"
            loading={opening}
            onPress={() => void open()}
          />
        </>
      ) : null}
      {error ? (
        <Text tone="danger" accessibilityRole="alert" testID="registration-private-error">
          {describeError(error).message}
        </Text>
      ) : null}
    </Card>
  );
}
