import type { SignUpWaiver } from "@sm/contracts";
import { isFullName, isReadableName, waiverEquipmentWording, waiverSignWording } from "@sm/domain";
import { type ComponentRef, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { useDoubleTapGuard } from "@/features/registration/useDoubleTapGuard";
import { Button, Card, CheckboxRow, Heading, makeStyles, Text, TextField } from "@/ui";
import { PdfViewer } from "./PdfViewer";
import { answered, type ChildPapers, EMPTY_PAPER, type PaperDraft, standing } from "./signDraft";
import { waiverApi } from "./waiverApi";
import { PAPER, SIGN } from "./wording";

const useStyles = makeStyles((t) => ({ step: { gap: t.space.lg } }));

/**
 * "Read and sign" (049, P6). A paper's Sign button works once its PDF was opened in this sign-up, and each has its own typed name.
 * Only the photo release can be answered no, without opening it.
 */
export function SignStep({
  code,
  waivers,
  childFirstName,
  seasonName,
  orgName,
  papers,
  opened,
  notice,
  onChange,
  onOpened,
  onChanged,
}: {
  code: string;
  waivers: readonly SignUpWaiver[];
  childFirstName: string;
  seasonName: string;
  orgName: string;
  papers: ChildPapers;
  /** The files the server has sent to this parent during this sign-up. */
  opened: ReadonlySet<string>;
  notice: string | null;
  onChange: (kind: SignUpWaiver["kind"], next: PaperDraft) => void;
  onOpened: (fileId: string) => void;
  /** The club replaced or removed the paper being opened. */
  onChanged: () => void;
}) {
  const styles = useStyles();
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, true);
  const [viewing, setViewing] = useState<SignUpWaiver | null>(null);
  // This step's buttons, and those under a closing viewer, appear where another was: a second tap must not sign.
  const tooSoon = useDoubleTapGuard(viewing === null);
  const words = waiverSignWording({ childFirstName, seasonName, orgName });

  return (
    <View style={styles.step} testID="signup-step-sign">
      <Heading ref={headingRef}>{SIGN.title}</Heading>
      <Text tone="muted">{SIGN.intro(waivers.length)}</Text>
      {notice ? (
        <Text tone="danger" accessibilityRole="alert" testID="sign-notice">
          {notice}
        </Text>
      ) : null}
      {waivers.map((w) => (
        <Paper
          key={w.kind}
          waiver={w}
          child={childFirstName}
          words={words}
          draft={papers[w.kind] ?? EMPTY_PAPER}
          read={opened.has(w.fileId)}
          tooSoon={tooSoon}
          onChange={(next) => onChange(w.kind, next)}
          onOpen={() => setViewing(w)}
        />
      ))}
      {viewing ? (
        <PdfViewer
          kind={viewing.kind}
          load={() => waiverApi.openForSignUp(code, viewing.fileId)}
          onShown={() => onOpened(viewing.fileId)}
          onClose={() => setViewing(null)}
          onRefused={(error) => {
            if (!isApiError(error, "edit_conflict")) return false;
            setViewing(null);
            onChanged();
            return true;
          }}
        />
      ) : null}
    </View>
  );
}

function Paper({
  waiver: w,
  child,
  words,
  draft,
  read,
  tooSoon,
  onChange,
  onOpen,
}: {
  waiver: SignUpWaiver;
  child: string;
  words: string;
  draft: PaperDraft;
  read: boolean;
  tooSoon: () => boolean;
  onChange: (next: PaperDraft) => void;
  onOpen: () => void;
}) {
  const done = standing(w, draft);
  const photo = w.kind === "photo";
  const childReady = !w.childSigns || draft.tooYoung || isReadableName(draft.childTyped);
  const canSign = read && isFullName(draft.typed) && childReady;
  const id = (part: string) => `sign-${w.kind}-${part}`;
  const openButton = (
    <Button
      variant="secondary"
      label={read ? SIGN.openAgain : SIGN.open}
      accessibilityLabel={`${read ? SIGN.openAgain : SIGN.open}, ${PAPER[w.kind]}`}
      testID={id("open")}
      onPress={onOpen}
    />
  );
  return (
    <Card testID={`sign-${w.kind}`}>
      <Heading level="heading">{PAPER[w.kind]}</Heading>
      <Text tone="muted">{w.name}</Text>
      {w.amountCents === null ? null : <Text>{waiverEquipmentWording(w.amountCents)}</Text>}
      {photo ? <Text testID={id("optional")}>{SIGN.canSayNo}</Text> : null}
      {done ? (
        <>
          <Text testID={id("done")}>
            {done.answer === "declined" ? SIGN.saidNo : SIGN.signedAs(draft.typed.trim())}
          </Text>
          {done.answer === "signed" && w.childSigns ? (
            <Text tone="muted">
              {draft.tooYoung
                ? SIGN.childTooYoung(child)
                : SIGN.childSignedAs(child, draft.childTyped.trim())}
            </Text>
          ) : null}
          {openButton}
          <Button
            variant="secondary"
            label={done.answer === "declined" ? SIGN.changeAnswer : SIGN.changeSignature}
            testID={id("change")}
            onPress={() => {
              if (!tooSoon()) onChange({ ...draft, done: null });
            }}
          />
        </>
      ) : (
        <>
          {draft.done ? (
            <Text tone="danger" testID={id("changed")}>
              {SIGN.paperChanged}
            </Text>
          ) : null}
          {openButton}
          <Text tone="muted" testID={id(read ? "read" : "unread")}>
            {read ? SIGN.read : SIGN.readFirst}
          </Text>
          <TextField
            label={SIGN.typedName}
            spokenLabel={`${SIGN.typedName}, ${PAPER[w.kind]}`}
            hint={SIGN.fullNameHint}
            testID={id("name")}
            value={draft.typed}
            onChangeText={(typed) => onChange({ ...draft, done: null, typed })}
            autoCapitalize="words"
            autoCorrect={false}
            maxLength={100}
          />
          {w.childSigns ? (
            <>
              {draft.tooYoung ? null : (
                <TextField
                  label={SIGN.childName(child)}
                  spokenLabel={`${SIGN.childName(child)}, ${PAPER[w.kind]}`}
                  testID={id("child-name")}
                  value={draft.childTyped}
                  onChangeText={(childTyped) => onChange({ ...draft, done: null, childTyped })}
                  autoCapitalize="words"
                  autoCorrect={false}
                  maxLength={100}
                />
              )}
              <CheckboxRow
                testID={id("too-young")}
                label={SIGN.tooYoung(child)}
                checked={draft.tooYoung}
                onChange={(tooYoung) => onChange({ ...draft, done: null, tooYoung })}
              />
            </>
          ) : null}
          <Text tone="muted" testID={id("words")}>
            {words}
          </Text>
          <Button
            label={SIGN.sign}
            accessibilityLabel={`${SIGN.sign}, ${PAPER[w.kind]}`}
            testID={id("button")}
            disabled={!canSign}
            onPress={() => {
              if (!tooSoon()) onChange({ ...draft, done: answered(w, "signed") });
            }}
          />
          {photo ? (
            <Button
              variant="secondary"
              label={SIGN.sayNo}
              testID={id("decline")}
              onPress={() => {
                if (!tooSoon()) onChange({ ...draft, done: answered(w, "declined") });
              }}
            />
          ) : null}
        </>
      )}
    </Card>
  );
}
