import type { EditConflict, SeasonQuestions } from "@sm/contracts";
import { SWITCHED_ITEMS, type SwitchedItem } from "@sm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useIsFocused, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";
import { ActionError, LoadError, retryTransient } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { useSeason } from "@/features/seasons/useSeasonQueries";
import {
  Button,
  Card,
  Heading,
  ListCard,
  ListRow,
  ListSection,
  Placeholder,
  Row,
  Screen,
  SwitchRow,
  Text,
} from "@/ui";
import { QUESTION_GROUPS, QUESTION_LABELS, QUESTIONS } from "./detailsWording";
import { registrationApi } from "./registrationApi";
import { useRegistrationsFailure } from "./useRegistrationQueries";

type Conflict = Pick<EditConflict, "changedBy" | "changedAt">;

/** The season page's "Questions" row, for `registrations.manage` only. Reads the org here so its arrival never re-renders the page. */
export function QuestionsRow({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  const router = useRouter();
  const org = useQuery({
    queryKey: queryKeys.org(orgId),
    queryFn: () => adminApi.org(orgId),
    enabled: orgId !== "",
    retry: retryTransient,
    select: (o) => o.permissions.includes("registrations.manage"),
    notifyOnChangeProps: ["data"],
  });
  if (!org.data) return null;
  return (
    <Row
      title={QUESTIONS.row}
      subtitle={QUESTIONS.rowDetail}
      testID="season-questions"
      onPress={() =>
        router.push({
          pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/questions",
          params: { orgId, seasonId },
        })
      }
    />
  );
}

/** What a season's sign-up asks (047, A1). Always-asked items are locked; an archived season is read only. */
export function QuestionsScreen({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  const season = useSeason(orgId, seasonId);
  const query = useQuery({
    queryKey: queryKeys.seasonQuestions(orgId, seasonId),
    queryFn: () => registrationApi.questions(orgId, seasonId),
    retry: retryTransient,
  });
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  useEffect(() => {
    if (query.error) onFailure(query.error);
  }, [query.error, onFailure]);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, true);

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: QUESTIONS.title }} />
      <Heading ref={headingRef}>{QUESTIONS.title}</Heading>
      {query.isError && !query.data ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {season.isError && !season.data ? (
        <LoadError error={season.error} onRetry={() => void season.refetch()} />
      ) : null}
      {query.isPending || season.isPending ? <Placeholder /> : null}
      {conflict ? <ConflictBanner testID="questions-conflict" conflict={conflict} /> : null}
      {query.data && season.data ? (
        // A newer version starts the switches again from what is saved.
        <Form
          key={query.data.version}
          orgId={orgId}
          seasonId={seasonId}
          questions={query.data}
          archived={season.data.archived !== null}
          onSubmit={() => setConflict(null)}
          onConflict={(c) => {
            setConflict(c);
            void query.refetch();
          }}
        />
      ) : null}
    </Screen>
  );
}

function Form({
  orgId,
  seasonId,
  questions,
  archived,
  onSubmit,
  onConflict,
}: {
  orgId: string;
  seasonId: string;
  questions: SeasonQuestions;
  archived: boolean;
  onSubmit: () => void;
  onConflict: (conflict: Conflict) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  const [on, setOn] = useState<ReadonlySet<SwitchedItem>>(() => new Set(questions.items));
  const [done, setDone] = useState(false);
  const dirty =
    !done && !archived && SWITCHED_ITEMS.some((i) => on.has(i) !== questions.items.includes(i));
  const { dialog, markSaved } = useDiscardGuard(dirty, { discardOnTabTap: true });

  const save = useMutation({
    mutationFn: () =>
      registrationApi.setQuestions(orgId, seasonId, {
        expectedVersion: questions.version,
        items: SWITCHED_ITEMS.filter((i) => on.has(i)),
      }),
    onMutate: onSubmit,
    onSuccess: (saved) => {
      markSaved();
      setDone(true);
      queryClient.setQueryData(queryKeys.seasonQuestions(orgId, seasonId), saved);
    },
    onError: (error) => {
      if (isApiError(error, "edit_conflict"))
        onConflict({
          changedBy: error.conflict?.changedBy ?? null,
          changedAt: error.conflict?.changedAt ?? new Date().toISOString(),
        });
      else if (isApiError(error, "season_archived"))
        void queryClient.invalidateQueries({ queryKey: queryKeys.season(orgId, seasonId) });
      else onFailure(error);
    },
  });

  // A slow save may land after the admin has left: only this page is ever closed.
  const focused = useIsFocused();
  useEffect(() => {
    if (done && focused) router.back();
  }, [done, focused, router]);

  return (
    <>
      <Text tone="muted">{QUESTIONS.lead}</Text>
      {archived ? (
        <Card testID="questions-archived">
          <Text>{QUESTIONS.archived}</Text>
        </Card>
      ) : null}
      <ListSection title={QUESTIONS.always}>
        <ListCard testID="questions-locked">
          {QUESTIONS.locked.map((label) => (
            <ListRow key={label} title={label} details={[QUESTIONS.always]} />
          ))}
        </ListCard>
      </ListSection>
      {QUESTION_GROUPS.map((group) => (
        <ListSection key={group.title} title={group.title}>
          <Card>
            {group.items.map((item) => (
              <SwitchRow
                key={item}
                testID={`question-${item}`}
                label={QUESTION_LABELS[item]}
                value={on.has(item)}
                disabled={archived || save.isPending}
                onValueChange={(next) =>
                  setOn((old) => {
                    const set = new Set(old);
                    if (next) set.add(item);
                    else set.delete(item);
                    return set;
                  })
                }
              />
            ))}
          </Card>
        </ListSection>
      ))}
      <ActionError
        error={isApiError(save.error, "edit_conflict") ? null : save.error}
        testID="questions-error"
        byCode={{ season_archived: QUESTIONS.archived }}
      />
      {archived ? null : (
        <Button
          label={QUESTIONS.save}
          testID="questions-save"
          disabled={!dirty}
          loading={save.isPending}
          onPress={() => save.mutate()}
        />
      )}
      {dialog}
    </>
  );
}
