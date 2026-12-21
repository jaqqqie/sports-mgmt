import { LOCATION_MAX, NOTES_MAX, OPPONENT_MAX, type ScheduleEvent } from "@sm/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { useOverRoom } from "@/features/chat/roomBelow";
import { ActionError, AlertText, LoadError, retryTransient } from "@/features/common/errors";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import {
  Button,
  DateField,
  Heading,
  makeStyles,
  RadioGroup,
  RadioOption,
  Screen,
  Text,
  TextField,
  TimeField,
} from "@/ui";
import { LocationField } from "./LocationField";
import { eventRemoved, lostAccess } from "./lostAccess";
import { type Preview, RepeatFields } from "./RepeatFields";
import {
  type AddEventsRequest,
  type ChangeEventRequest,
  type Scope,
  scheduleApi,
} from "./scheduleApi";
import { postSaved } from "./scheduleNotice";
import { eventKey, formKey, refreshSchedules } from "./useTeamSchedule";
import { EVENT, FORM, fieldSentence } from "./wording";

const useStyles = makeStyles((t) => ({
  bar: { flexDirection: "row" as const, justifyContent: "space-between" as const, gap: t.space.sm },
  kinds: { flexDirection: "row" as const, gap: t.space.sm },
  kind: { flex: 1 },
}));

type Kind = "game" | "practice";
type HomeAway = "home" | "away";

/** Everything the form holds, in the shapes the fields take (times as `HH:MM`, days as ISO dates). */
type Values = {
  kind: Kind;
  date: string | null;
  start: string | null;
  end: string | null;
  arrive: string | null;
  opponent: string;
  homeAway: HomeAway | null;
  location: string;
  notes: string;
  repeat: boolean;
  weekdays: ReadonlySet<number>;
  first: string | null;
  until: string | null;
};

const BLANK: Values = {
  kind: "practice",
  date: null,
  start: null,
  end: null,
  arrive: null,
  opponent: "",
  homeAway: null,
  location: "",
  notes: "",
  repeat: false,
  weekdays: new Set(),
  first: null,
  until: null,
};

const fromEvent = (e: ScheduleEvent): Values => ({
  ...BLANK,
  kind: e.kind,
  date: e.date,
  start: e.startTime,
  end: e.endTime,
  arrive: e.arriveTime,
  opponent: e.opponent ?? "",
  homeAway: e.homeAway,
  location: e.location,
  notes: e.notes ?? "",
});

/** Where each server-side field error is shown. */
type Slot =
  | "date"
  | "start"
  | "end"
  | "arrive"
  | "opponent"
  | "homeAway"
  | "location"
  | "notes"
  | "first"
  | "until"
  | "days";
const SLOT: Record<string, Slot> = {
  date: "date",
  startTime: "start",
  endTime: "end",
  arriveTime: "arrive",
  opponent: "opponent",
  homeAway: "homeAway",
  location: "location",
  notes: "notes",
  firstDate: "first",
  untilDate: "until",
  weekdays: "days",
};
type Errors = Partial<Record<Slot, string>>;

/** The preview's rule as typed now, or null while it isn't complete. */
function ruleOf(v: Values, repeating: boolean) {
  if (!repeating || !v.first || !v.until || v.weekdays.size === 0) return null;
  return {
    firstDate: v.first,
    untilDate: v.until,
    weekdays: [...v.weekdays].sort((a, b) => a - b),
  };
}

/**
 * Add event (admin), Add practice (head coach) and Edit event: one full-screen form (US1-2..6, US3-1, US4-3; FR-001..FR-005, FR-017).
 * Add: Game or Practice (admin; a head coach has no choice), date, start, end, Arrive by, opponent and Home/Away (games), location with
 * the org's most used places, notes; a practice may repeat weekly, and the server's preview ("20 practices") is asked 300 ms after
 * the last change. Edit: the same fields filled from the event, no kind and no repeat; only what changed is sent, with the version
 * loaded. Nothing is saved until Save; Cancel and the system back discard without asking. `addId` is made when the form opens and
 * reused on retry (ADR 0014). 422 `fields` show beside each field in the contract's sentences; a 409 (archived, ended, cancelled)
 * says so and the form stays; a conflict shows the banner and reloads what is saved; a 404 is lost access (announced, then `back()`).
 * Focus: the title. After a save the opener announces the result (Add: here, `Added …`; Edit: the event page, `Saved.`).
 */
export function AddEventPage({ scope, eventId }: { scope: Scope; eventId?: string }) {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const editing = eventId !== undefined;
  const coach = scope.kind === "teams";
  const [addId] = useState(() => randomUUID());
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  const leaving = useRef(false);

  const form = useQuery({
    queryKey: formKey(scope),
    queryFn: () => scheduleApi.form(scope),
    retry: retryTransient,
  });
  const detail = useQuery({
    queryKey: eventKey(scope, eventId ?? ""),
    queryFn: () => scheduleApi.event(scope, eventId ?? ""),
    enabled: editing,
    retry: retryTransient,
  });
  const ev = detail.data?.event;

  const [values, setValues] = useState<Values>({ ...BLANK, kind: coach ? "practice" : "game" });
  const [version, setVersion] = useState<number | null>(null);
  const [server, setServer] = useState<{
    fields: Record<string, string>;
    eventCount?: number | undefined;
  }>({
    fields: {},
  });
  const [client, setClient] = useState<Errors>({});
  const [conflict, setConflict] = useState<{
    changedBy: { name: string; isMe: boolean } | null;
    changedAt: string;
  } | null>(null);
  const loadedFor = useRef<string | null>(null);
  // Edit: the fields take the event's values once, and again after a conflict reloads what is saved.
  useEffect(() => {
    if (!ev || loadedFor.current === `${ev.id}:${ev.version}`) return;
    if (loadedFor.current !== null && conflict === null) return;
    loadedFor.current = `${ev.id}:${ev.version}`;
    setValues(fromEvent(ev));
    setVersion(ev.version);
  }, [ev, conflict]);

  const names = {
    org: (detail.data ?? form.data)?.org.name,
    team: (detail.data ?? form.data)?.team.name,
  };
  const season = (detail.data ?? form.data)?.season;
  const today = (detail.data ?? form.data)?.today;
  const ready = editing ? ev !== undefined : true;
  useFocusWhenReady(titleRef, ready);

  const overRoom = useOverRoom();
  // Over an event opened from a chat room (035): back to that event, which finds it gone, says so and goes on to the room.
  const removed = () => (overRoom ? router.back() : eventRemoved(scope));
  const lost = (error: unknown) => isApiError(error) && error.status === 404;
  const lose = () => {
    if (leaving.current) return;
    leaving.current = true;
    lostAccess(scope, names, "back");
  };
  useEffect(() => {
    if (lost(form.error) || lost(detail.error)) lose();
  });
  useEffect(() => {
    if (editing && isApiError(detail.error, "gone") && !leaving.current) {
      leaving.current = true;
      removed();
    }
  });

  const set = <K extends keyof Values>(key: K, value: Values[K], ...slots: Slot[]) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (slots.length > 0) {
      setClient((e) => omit(e, slots));
      setServer((s) => ({
        ...s,
        fields: Object.fromEntries(
          Object.entries(s.fields).filter(([f]) => !slots.includes(SLOT[f] as Slot)),
        ),
      }));
    }
  };

  const repeating = !editing && values.kind === "practice" && values.repeat;
  const rule = ruleOf(values, repeating);
  const ruleKey = rule ? JSON.stringify(rule) : "";
  const [asked, setAsked] = useState("");
  useEffect(() => {
    if (!ruleKey) {
      setAsked("");
      return;
    }
    const id = setTimeout(() => setAsked(ruleKey), 300);
    return () => clearTimeout(id);
  }, [ruleKey]);
  const preview = useQuery({
    queryKey: [...formKey(scope), "preview", asked],
    queryFn: () => scheduleApi.preview(scope, JSON.parse(asked)),
    enabled: asked !== "" && form.isSuccess,
    retry: false,
  });
  const shownPreview: Preview | undefined =
    asked !== "" && asked === ruleKey ? preview.data : undefined;
  const saveCount =
    shownPreview && !shownPreview.issue && shownPreview.count > 0 ? shownPreview.count : null;

  const sentences = (fields: Record<string, string>, eventCount: number | undefined): Errors => {
    const out: Errors = {};
    const ctx = {
      seasonName: season?.name ?? "This season",
      seasonStart: season?.startDate ?? "",
      seasonEnd: season?.endDate ?? "",
      date: values.date ?? values.first,
      eventCount,
    };
    for (const [field, reason] of Object.entries(fields)) {
      const slot = SLOT[field];
      const text = fieldSentence(field, reason, ctx);
      if (slot && text) out[slot] = text;
    }
    return out;
  };
  const serverErrors = sentences(server.fields, server.eventCount);
  const errors: Errors = { ...serverErrors, ...client };
  const unplaced = Object.entries(server.fields).some(
    ([f, r]) =>
      !SLOT[f] ||
      !fieldSentence(f, r, { seasonName: "", seasonStart: "", seasonEnd: "", date: null }),
  );

  const save = useMutation({
    mutationFn: async () => {
      if (editing) {
        const patch = patchOf(ev as ScheduleEvent, values);
        return {
          kind: "edit" as const,
          response: await scheduleApi.change(scope, eventId, {
            expectedVersion: version ?? 1,
            patch,
          }),
        };
      }
      return {
        kind: "add" as const,
        response: await scheduleApi.add(scope, bodyOf(addId, values, repeating)),
      };
    },
    onMutate: () => {
      setConflict(null);
      setServer({ fields: {} });
    },
    onSuccess: async (done) => {
      leaving.current = true;
      if (done.kind === "add") {
        announce(FORM.added(done.response.added));
        void refreshSchedules(queryClient, scope);
      } else {
        postSaved();
        await refreshSchedules(queryClient, scope, eventId === undefined ? {} : { event: eventId });
      }
      router.back();
    },
    onError: async (error) => {
      if (lost(error)) {
        lose();
      } else if (isApiError(error, "validation_failed") && error.fields) {
        setServer({ fields: error.fields, eventCount: error.eventCount });
      } else if (isApiError(error, "edit_conflict")) {
        setConflict(error.conflict ?? { changedBy: null, changedAt: new Date().toISOString() });
        await detail.refetch();
      } else if (isApiError(error, "event_ended") || isApiError(error, "event_cancelled")) {
        void detail.refetch();
      } else if (isApiError(error, "gone")) {
        if (!leaving.current) {
          leaving.current = true;
          removed();
        }
      }
    },
  });

  const submit = () => {
    const found = checkValues(values, repeating);
    setClient(found);
    if (Object.keys(found).length > 0) return;
    // Nothing changed: nothing to save, and nothing for the event page to announce.
    if (ev && Object.keys(patchOf(ev, values)).length === 0) {
      leaving.current = true;
      router.back();
      return;
    }
    save.mutate();
  };

  const title = editing ? FORM.titleEdit : coach ? FORM.titlePractice : FORM.titleAdd;
  const game = values.kind === "game";
  const loadError = detail.error ?? form.error;
  const showForm = editing ? ev !== undefined : true;
  // What belongs to no field: a 422 with a field or reason the form has no sentence for, an archived, ended or cancelled refusal, offline, a failure.
  const failure =
    save.error &&
    !lost(save.error) &&
    !isApiError(save.error, "edit_conflict") &&
    !isApiError(save.error, "gone") &&
    !(isApiError(save.error, "validation_failed") && !unplaced)
      ? save.error
      : null;

  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title, headerBackVisible: false }} />
      {loadError && !lost(loadError) && !isApiError(loadError, "gone") ? (
        <LoadError
          error={loadError}
          onRetry={() => {
            void form.refetch();
            if (editing) void detail.refetch();
          }}
        />
      ) : null}
      {showForm ? (
        <>
          <View style={styles.bar}>
            <Button
              variant="secondary"
              label={FORM.cancel}
              testID="add-event-cancel"
              onPress={() => router.back()}
            />
            <Button
              label={saveCount !== null ? FORM.saveMany(saveCount) : FORM.save}
              testID="add-event-save"
              loading={save.isPending}
              onPress={submit}
            />
          </View>
          <Heading ref={titleRef} testID="add-event-title">
            {title}
          </Heading>
          {names.team && season ? (
            <Text tone="muted" testID="add-event-header">
              {FORM.header(names.team, season.name)}
            </Text>
          ) : null}
          {conflict ? <ConflictBanner testID="add-event-conflict" conflict={conflict} /> : null}
          {!editing && !coach ? (
            <RadioGroup label={FORM.kindGroup}>
              <View style={styles.kinds}>
                <View style={styles.kind}>
                  <RadioOption
                    label={FORM.game}
                    selected={game}
                    onPress={() => set("kind", "game", "date")}
                    testID="add-event-kind-game"
                  />
                </View>
                <View style={styles.kind}>
                  <RadioOption
                    label={FORM.practice}
                    selected={!game}
                    onPress={() => set("kind", "practice")}
                    testID="add-event-kind-practice"
                  />
                </View>
              </View>
            </RadioGroup>
          ) : null}
          {game ? (
            <TextField
              label={FORM.opponent}
              value={values.opponent}
              onChangeText={(t) => set("opponent", t, "opponent")}
              error={errors.opponent}
              errorInLabel
              maxLength={OPPONENT_MAX}
              autoCapitalize="words"
              testID="add-event-opponent"
            />
          ) : null}
          {game ? (
            <View>
              <RadioGroup label={FORM.homeAway}>
                <RadioOption
                  label={FORM.home}
                  selected={values.homeAway === "home"}
                  onPress={() => set("homeAway", "home", "homeAway")}
                  testID="add-event-home"
                />
                <RadioOption
                  label={FORM.away}
                  selected={values.homeAway === "away"}
                  onPress={() => set("homeAway", "away", "homeAway")}
                  testID="add-event-away"
                />
              </RadioGroup>
              {errors.homeAway ? (
                <AlertText message={errors.homeAway} testID="add-event-homeaway-error" />
              ) : null}
            </View>
          ) : null}
          {repeating ? null : (
            <DateField
              label={FORM.date}
              value={values.date}
              onChange={(d) => set("date", d, "date", "start", "end", "arrive")}
              {...(today ? { initialValue: today } : null)}
              error={errors.date}
              errorInLabel
              testID="add-event-date"
            />
          )}
          <TimeField
            label={FORM.start}
            value={values.start}
            onChange={(t) => set("start", t, "start", "end", "arrive")}
            error={errors.start}
            testID="add-event-start"
          />
          <TimeField
            label={FORM.end}
            value={values.end}
            onChange={(t) => set("end", t, "end")}
            initialValue={values.start ?? "19:30"}
            error={errors.end}
            testID="add-event-end"
          />
          <TimeField
            label={FORM.arrive}
            value={values.arrive}
            onChange={(t) => set("arrive", t, "arrive")}
            initialValue={values.start ?? "17:45"}
            error={errors.arrive}
            testID="add-event-arrive"
          />
          <LocationField
            value={values.location}
            onChange={(t) => set("location", t, "location")}
            suggestions={form.data?.locations ?? []}
            error={errors.location}
            maxLength={LOCATION_MAX}
          />
          <TextField
            label={FORM.notes}
            value={values.notes}
            onChangeText={(t) => set("notes", t, "notes")}
            error={errors.notes}
            errorInLabel
            multiline
            maxLength={NOTES_MAX}
            testID="add-event-notes"
          />
          {!editing && !game ? (
            <RepeatFields
              on={values.repeat}
              onToggle={(next) => set("repeat", next)}
              weekdays={values.weekdays}
              onWeekday={(day, next) => {
                const days = new Set(values.weekdays);
                if (next) days.add(day);
                else days.delete(day);
                set("weekdays", days, "days");
              }}
              firstDate={values.first}
              onFirst={(d) => set("first", d, "first", "start", "end", "arrive")}
              untilDate={values.until}
              onUntil={(d) => set("until", d, "until")}
              today={today}
              startTime={values.start}
              endTime={values.end}
              preview={shownPreview}
              season={season}
              errors={{
                ...(errors.days ? { days: errors.days } : null),
                ...(errors.first ? { first: errors.first } : null),
                ...(errors.until ? { until: errors.until } : null),
              }}
            />
          ) : null}
          <ActionError
            error={failure}
            testID="add-event-error"
            byCode={{
              event_ended: EVENT.ended,
              event_cancelled: EVENT.wasCancelled,
              season_archived: FORM.archived.season_archived,
              team_archived: FORM.archived.team_archived,
              validation_failed: FORM.generic,
            }}
            onRetry={submit}
          />
        </>
      ) : null}
    </Screen>
  );
}

function omit(errors: Errors, slots: Slot[]): Errors {
  return Object.fromEntries(Object.entries(errors).filter(([s]) => !slots.includes(s as Slot)));
}

/** What the form can check without the server: a missing value that can't be sent at all. */
function checkValues(v: Values, repeating: boolean): Errors {
  const out: Errors = {};
  if (repeating) {
    if (!v.first) out.first = FORM.pickFirst;
    if (!v.until) out.until = FORM.pickUntil;
    if (v.weekdays.size === 0) out.days = FORM.noDays;
  } else if (!v.date) out.date = FORM.pickDate;
  if (!v.start) out.start = FORM.pickStart;
  if (!v.end) out.end = FORM.pickEnd;
  if (v.location.trim() === "") out.location = "Enter a location.";
  if (v.kind === "game") {
    if (v.opponent.trim() === "") out.opponent = "Enter the opponent.";
    if (v.homeAway === null) out.homeAway = "Pick Home or Away.";
  }
  return out;
}

/** `POST …/events`: a practice carries no opponent or Home/Away; a repeat carries the rule and no `date`. */
function bodyOf(addId: string, v: Values, repeating: boolean): AddEventsRequest {
  const rule = ruleOf(v, repeating);
  return {
    addId,
    kind: v.kind,
    ...(rule ? null : { date: v.date as string }),
    startTime: v.start as string,
    endTime: v.end as string,
    arriveTime: v.arrive,
    location: v.location.trim(),
    ...(v.kind === "game"
      ? { opponent: v.opponent.trim(), homeAway: v.homeAway as HomeAway }
      : null),
    notes: v.notes.trim() === "" ? null : v.notes.trim(),
    repeat: rule,
  };
}

/** `PATCH …/events/{id}`: only what changed. */
function patchOf(was: ScheduleEvent, v: Values): ChangeEventRequest["patch"] {
  const patch: ChangeEventRequest["patch"] = {};
  if (v.date && v.date !== was.date) patch.date = v.date;
  if (v.start && v.start !== was.startTime) patch.startTime = v.start;
  if (v.end && v.end !== was.endTime) patch.endTime = v.end;
  if (v.arrive !== was.arriveTime) patch.arriveTime = v.arrive;
  if (v.location.trim() !== was.location) patch.location = v.location.trim();
  if (was.kind === "game") {
    if (v.opponent.trim() !== (was.opponent ?? "")) patch.opponent = v.opponent.trim();
    if (v.homeAway && v.homeAway !== was.homeAway) patch.homeAway = v.homeAway;
  }
  const notes = v.notes.trim() === "" ? null : v.notes.trim();
  if (notes !== was.notes) patch.notes = notes;
  return patch;
}
