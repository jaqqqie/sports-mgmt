import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, useIsFocused, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useLeague, useLeagueFailure } from "@/features/admin/useLeagueQueries";
import { ActionError, AlertText, LoadError } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import {
  Button,
  Heading,
  makeStyles,
  RadioGroup,
  RadioOption,
  Screen,
  Text,
  TextField,
} from "@/ui";
import { ClubMemberRow } from "./ClubMemberRow";
import { refreshAdmin } from "./refreshAdmin";
import { startApi, unanswered } from "./startApi";
import { CLUBS, START_ERRORS, UNANSWERED } from "./wording";

const useStyles = makeStyles((t) => ({ list: { gap: t.space.md } }));

type Runs = "me" | "other" | null;
type Errors = { name?: string | undefined; runs?: string | undefined };

/**
 * 051 A4: a club's name and who runs it; several can be added. "Someone else" goes on to the invite. Opened after starting a
 * league (`isNew`) or from the league page's "Add a club". Done lands on the league page.
 */
export function AddClubsScreen({ leagueId, isNew }: { leagueId: string; isNew: boolean }) {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const league = useLeague(leagueId);
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me });
  const onFailure = useLeagueFailure(leagueId);
  const focused = useIsFocused();
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  useInitialFocus(headingRef);
  // One id per club: a retry after a lost answer sends the same one.
  const [clubId, setClubId] = useState(() => randomUUID());
  const [name, setName] = useState("");
  const [runs, setRuns] = useState<Runs>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [added, setAdded] = useState<string | null>(null);
  const [toInvite, setToInvite] = useState<string | null>(null);
  const sending = useRef(false);
  const { dialog } = useDiscardGuard(name !== "", { discardOnTabTap: true });

  const add = useMutation({
    mutationFn: async (body: { id: string; name: string; iRunIt: boolean }) => {
      await startApi.addClub(leagueId, body);
      if (body.iRunIt) await refreshAdmin(queryClient, "club");
      await queryClient.invalidateQueries({ queryKey: queryKeys.league(leagueId), exact: true });
    },
    onSuccess: (_, body) => {
      setAdded(body.name);
      setName("");
      setRuns(null);
      setClubId(randomUUID());
      if (!body.iRunIt) setToInvite(body.id);
    },
    onError: onFailure,
    onSettled: () => {
      sending.current = false;
    },
  });

  // Once the form is empty again (nothing to discard), and only from this screen.
  useEffect(() => {
    if (!toInvite || !focused) return;
    setToInvite(null);
    router.push({
      pathname: "/(tabs)/admin/league/[leagueId]/club-invite",
      params: { leagueId, orgId: toInvite },
    });
  }, [toInvite, focused, leagueId, router]);

  const fixed = add.isPending || unanswered(add.error);

  const submit = () => {
    const found: Errors = {
      name: name.trim() ? undefined : "Enter a name.",
      runs: runs ? undefined : CLUBS.whoMissing,
    };
    setErrors(found);
    if (found.name || found.runs || sending.current) return;
    sending.current = true;
    add.mutate({ id: clubId, name: name.trim(), iRunIt: runs === "me" });
  };

  const done = () => {
    // With one league and no club of one's own, admin mode's root is this league's page: go back to it.
    const admin = me.data?.admin;
    if (admin && admin.orgCount === 0 && admin.leagueCount === 1) router.back();
    else router.dismissTo({ pathname: "/(tabs)/admin/league/[leagueId]", params: { leagueId } });
  };

  const members = league.data?.members ?? [];
  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: "" }} />
      <Heading ref={headingRef}>{isNew ? CLUBS.addYours : CLUBS.addOne}</Heading>
      {added ? (
        <View accessibilityLiveRegion="polite">
          <Text tone="success" testID="add-club-added">
            {CLUBS.added(added)}
          </Text>
        </View>
      ) : null}
      <TextField
        testID="add-club-name"
        label={CLUBS.name}
        value={name}
        editable={!fixed}
        onChangeText={(t) => {
          setName(t);
          setErrors((e) => ({ ...e, name: undefined }));
        }}
        error={errors.name}
        maxLength={100}
        autoCapitalize="words"
      />
      <RadioGroup label={CLUBS.who} boxed>
        <RadioOption
          boxed
          label={CLUBS.me}
          selected={runs === "me"}
          disabled={fixed}
          onPress={() => {
            setRuns("me");
            setErrors((e) => ({ ...e, runs: undefined }));
          }}
          testID="add-club-run-me"
        />
        <RadioOption
          boxed
          label={CLUBS.other}
          selected={runs === "other"}
          disabled={fixed}
          onPress={() => {
            setRuns("other");
            setErrors((e) => ({ ...e, runs: undefined }));
          }}
          testID="add-club-run-other"
        />
      </RadioGroup>
      {errors.runs ? <AlertText message={errors.runs} testID="add-club-run-error" /> : null}
      <ActionError
        error={add.error}
        testID="add-club-error"
        byCode={START_ERRORS}
        onRetry={submit}
      />
      {unanswered(add.error) ? <Text tone="muted">{UNANSWERED}</Text> : null}
      <Button label={CLUBS.save} testID="add-club-save" loading={add.isPending} onPress={submit} />
      {league.isError ? (
        <LoadError error={league.error} onRetry={() => void league.refetch()} />
      ) : null}
      <View style={styles.list}>
        {members.map((m) => (
          <ClubMemberRow key={m.id} leagueId={leagueId} member={m} canInvite />
        ))}
      </View>
      <Button variant="secondary" label={CLUBS.done} testID="add-club-done" onPress={done} />
      {dialog}
    </Screen>
  );
}
