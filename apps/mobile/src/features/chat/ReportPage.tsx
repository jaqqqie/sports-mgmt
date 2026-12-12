import { chatTagLabel, dayLabel, timeLabel } from "@sm/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { focusNode, useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { AlertText, LoadError, retryTransient } from "@/features/common/errors";
import { useOriginBack } from "@/features/notices/useOriginBack";
import { Button, Card, ConfirmDialog, Heading, makeStyles, Screen, Text } from "@/ui";
import { ChatMfaNeeded } from "./ChatMfaNeeded";
import { chatApi } from "./chatApi";
import { chatErrorMessage } from "./errors";
import { REMOVE, REPORT_PAGE, ROOM } from "./wording";

/** "Tue, Sep 7, 4:20 PM": the report page is read days later, so a bare clock time would not say which day. */
const when = (localDate: string, localTime: string): string =>
  `${dayLabel(localDate)}, ${timeLabel(localTime)}`;

const useStyles = makeStyles((t) => ({
  block: { gap: t.space.xs },
  actions: { gap: t.space.sm },
}));

/**
 * The report page in Activity, for an admin who handles reports (spec US6-4, FR-011, FR-030; CH): the team and season, the post as sent, its
 * earlier texts if it was edited and its removed text if it was removed (shown only here), who reported it and their note, then Remove message,
 * Open in chat and Close report. Closing records who closed it and the page stays, read-only; closing a report someone else closed (409)
 * reads the page again. A report this adult can no longer read (deleted, another org's, or their own post, which the server answers 410 for
 * every one of those cases) or no longer be an admin (404) is the not-available sentence and none of the report. Focus: the heading.
 */
export function ReportPage({ orgId, reportId }: { orgId: string; reportId: string }) {
  const styles = useStyles();
  const router = useRouter();
  const qc = useQueryClient();
  const origin = useOriginBack(reportId);
  const q = useQuery({
    queryKey: queryKeys.chatReport(orgId, reportId),
    queryFn: () => chatApi.reportDetail(orgId, reportId),
    enabled: orgId !== "" && reportId !== "",
    retry: retryTransient,
  });
  const mfaNeeded = isApiError(q.error, "mfa_required");
  const gone = isApiError(q.error) && (q.error.status === 404 || q.error.status === 410);
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const openHolder = useRef<unknown>(null);
  const removeHolder = useRef<unknown>(null);
  useFocusWhenReady(headingRef, q.isSuccess || gone);
  const remember = useReturnFocus(headingRef);
  useRefreshOnFocus(q.refetch);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const d = q.data;
  const refetch = () => qc.invalidateQueries({ queryKey: queryKeys.chatReport(orgId, reportId) });

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setConflict(false);
    try {
      await action();
    } catch (e) {
      if (isApiError(e, "edit_conflict")) {
        setConfirmRemove(false);
        setConflict(true);
        await refetch();
      } else if (isApiError(e) && (e.status === 404 || e.status === 410)) {
        setConfirmRemove(false);
        await refetch();
      } else setError(chatErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const close = () =>
    run(async () => {
      if (!d) return;
      await chatApi.closeReport(orgId, reportId, d.report.version);
      announce(REPORT_PAGE.closedAnnounce);
      await refetch();
    });
  const removeMessage = () =>
    run(async () => {
      if (!d) return;
      await chatApi.remove(d.post.id, reportId);
      setConfirmRemove(false);
      await refetch();
      void qc.invalidateQueries({ queryKey: queryKeys.chatRoom(d.team.id) });
      focusNode(headingRef.current); // the Remove button is gone: focus goes to the page's heading
    });

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "", ...origin }} />
      <Heading ref={headingRef} testID="report-page-heading">
        {REPORT_PAGE.heading}
      </Heading>
      {q.isError && !gone && !mfaNeeded ? (
        <LoadError error={q.error} onRetry={() => void q.refetch()} />
      ) : null}
      {mfaNeeded ? <ChatMfaNeeded /> : null}
      {gone ? (
        <Text tone="muted" testID="report-page-notice">
          {REPORT_PAGE.notAvailable}
        </Text>
      ) : null}
      {d ? (
        <>
          <Text tone="muted" testID="report-page-team">
            {`${d.team.name} · ${d.team.seasonName}`}
          </Text>
          <Card testID="report-page-post">
            <View style={styles.block}>
              <Text variant="label">{d.post.sender.name}</Text>
              <Text variant="caption" tone="muted">
                {`${chatTagLabel(d.post.sender)} · ${when(d.post.localDate, d.post.localTime)}`}
              </Text>
              <Text>
                {d.post.removed || d.post.currentText === null ? ROOM.removed : d.post.currentText}
              </Text>
            </View>
          </Card>
          {d.post.earlierTexts.length > 0 ? (
            <>
              <Heading level="heading" testID="report-page-earlier-heading">
                {REPORT_PAGE.earlier}
              </Heading>
              {d.post.earlierTexts.map((e, i) => (
                // The list is fixed for a render and has no ids: oldest first, so its position is its identity.
                // biome-ignore lint/suspicious/noArrayIndexKey: see above
                <View key={i} style={styles.block} testID={`report-page-earlier-${i}`}>
                  <Text>{e.text}</Text>
                  <Text variant="caption" tone="muted">
                    {when(e.localDate, e.localTime)}
                  </Text>
                </View>
              ))}
            </>
          ) : null}
          {d.post.removedText !== null ? (
            <>
              <Heading level="heading" testID="report-page-removed-heading">
                {REPORT_PAGE.removedText}
              </Heading>
              <Text testID="report-page-removed-text">{d.post.removedText}</Text>
            </>
          ) : null}
          <Text variant="label" testID="report-page-reporter">
            {REPORT_PAGE.reportedBy(d.report.reporter.name)}
          </Text>
          {d.report.note ? <Text testID="report-page-note">{d.report.note}</Text> : null}
          {d.report.closed ? (
            <Text testID="report-page-closed">
              {REPORT_PAGE.closedBy(
                d.report.closed.byName,
                when(d.report.closed.localDate, d.report.closed.localTime),
              )}
            </Text>
          ) : null}
          {conflict ? (
            <Text accessibilityRole="alert" testID="report-page-conflict">
              {REPORT_PAGE.conflict}
            </Text>
          ) : null}
          {error && !confirmRemove ? (
            <AlertText message={error} testID="report-page-error" />
          ) : null}
          <View style={styles.actions}>
            {d.can.remove && !d.post.removed ? (
              <Button
                ref={(node) => {
                  removeHolder.current = node;
                }}
                variant="danger"
                label={REPORT_PAGE.remove}
                onPress={() => {
                  setError(null);
                  setConfirmRemove(true);
                }}
                disabled={busy}
                testID="report-page-remove"
              />
            ) : null}
            <Button
              ref={(node) => {
                openHolder.current = node;
              }}
              variant="secondary"
              label={REPORT_PAGE.open}
              onPress={() => {
                remember(openHolder);
                router.push({
                  pathname: "/(tabs)/home/activity/chat-room/[teamId]",
                  params: { teamId: d.team.id, at: d.post.id },
                });
              }}
              testID="report-page-open"
            />
            {d.can.close && d.report.closed === null ? (
              <Button
                label={REPORT_PAGE.close}
                onPress={() => void close()}
                loading={busy}
                testID="report-page-close"
              />
            ) : null}
          </View>
        </>
      ) : null}
      {/* The report page's reader is never the sender (the server refuses an admin's own post), so it is always someone else's message. */}
      <ConfirmDialog
        visible={confirmRemove}
        testIDPrefix="chat-remove"
        title={REMOVE.question}
        message={REMOVE.everyone}
        confirmLabel={REMOVE.confirm}
        cancelLabel={REMOVE.cancel}
        destructive
        confirmDisabled={busy}
        error={confirmRemove ? error : null}
        onConfirm={() => void removeMessage()}
        onCancel={() => {
          setConfirmRemove(false);
          setError(null);
          focusNode(removeHolder.current);
        }}
      />
    </Screen>
  );
}
