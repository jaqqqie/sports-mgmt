import type {
  EditConflict,
  RoleDefinition,
  SeasonDetail,
  Team,
  TeamStaffEntry,
} from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ComponentRef, useRef, useState } from "react";
import { Modal, View } from "react-native";
import { announce } from "@/a11y/announce";
import { useInitialFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useAdminFailure } from "@/features/admin/useAdminQueries";
import { ActionError } from "@/features/common/errors";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { TEAM_FORM } from "@/features/teams/wording";
import { Button, Card, ConfirmDialog, Heading, makeStyles } from "@/ui";
import { staffApi } from "./staffApi";
import { postTeamNotice } from "./teamNotice";
import { useStaffCache } from "./useStaff";
import { firstNameOf, NOTICE, positionPhrase, SHEET, withArticle } from "./wording";

type Member = Extract<TeamStaffEntry, { kind: "member" }>;
type Conflict = Pick<EditConflict, "changedBy" | "changedAt">;
/** `written`: the change was saved; `gone`: the person is no longer on the team; `dismissed`: Close or Android back. */
export type SheetClosed = "written" | "gone" | "dismissed";

const useStyles = makeStyles((t) => ({
  overlay: {
    flex: 1,
    backgroundColor: t.color.overlay,
    justifyContent: "flex-end" as const,
    alignItems: "center" as const,
    padding: t.space.lg,
  },
  box: { width: "100%" as const, maxWidth: t.layout.maxContentWidth },
  actions: { gap: t.space.sm, marginTop: t.space.sm },
}));

/** What the sheet says that the staff wording table has no key for. */
const SHEET_TEXT = {
  gone: (name: string): string => `${name} is no longer on this team.`,
  swapNote: (first: string, team: string): string => `${first} stays on ${team}.`,
} as const;

const fullName = (m: Member): string => `${m.firstName} ${m.lastName}`;

function SheetBody({
  title,
  conflict,
  failure,
  canHead,
  canAssistant,
  busy,
  onHead,
  onAssistant,
  onRemove,
  onSeeAll,
  onClose,
  seeAllFirst,
}: {
  title: string;
  conflict: Conflict | null;
  failure: unknown;
  canHead: string | null;
  canAssistant: string | null;
  busy: boolean;
  onHead: () => void;
  onAssistant: () => void;
  onRemove: () => void;
  onSeeAll: () => void;
  onClose: () => void;
  seeAllFirst: string;
}) {
  const styles = useStyles();
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  useInitialFocus(titleRef);
  return (
    <View style={styles.overlay} accessibilityViewIsModal testID="staff-sheet">
      <View style={styles.box}>
        <Card>
          <Heading ref={titleRef} level="heading" testID="staff-sheet-title">
            {title}
          </Heading>
          {conflict ? <ConflictBanner testID="staff-sheet-conflict" conflict={conflict} /> : null}
          <ActionError error={failure} testID="staff-sheet-error" />
          <View style={styles.actions}>
            {canHead ? (
              <Button
                label={SHEET.makeHead(canHead)}
                testID="staff-sheet-make-head"
                loading={busy}
                onPress={onHead}
              />
            ) : null}
            {canAssistant ? (
              <Button
                label={SHEET.makeAssistant(canAssistant)}
                testID="staff-sheet-make-assistant"
                loading={busy}
                onPress={onAssistant}
              />
            ) : null}
            <Button
              label={SHEET.remove}
              variant="danger"
              testID="staff-sheet-remove"
              onPress={onRemove}
            />
            <Button
              label={SHEET.seeAll(seeAllFirst)}
              variant="secondary"
              testID="staff-sheet-see-all"
              onPress={onSeeAll}
            />
            <Button
              label={SHEET.close}
              variant="secondary"
              testID="staff-sheet-close"
              onPress={onClose}
            />
          </View>
        </Card>
      </View>
    </View>
  );
}

/**
 * The coach-on-team sheet (US2-3, US2-4, FR-017, FR-022): a modal opened from a coach row of the team page. Make head
 * coach (asks the swap question first when another head exists, then one change) or Make assistant, Remove from this
 * team (asks first), See all of <first>'s teams. Every write sends the version the sheet showed; the sheet closes on
 * success with the notice posted to the team page. `409 edit_conflict` keeps the sheet open with who and when
 * (`error.conflict`), re-rendered from `current`; `410` says the person is no longer on the team and closes.
 * One modal at a time: the confirmation replaces the sheet while it is asked.
 */
export function CoachSheet({
  orgId,
  seasonId,
  team,
  entry,
  role,
  onClose,
  onSeeAll,
}: {
  orgId: string;
  seasonId: string;
  team: Team;
  entry: Member;
  /** The role definition of the entry; the sheet offers no position change without one. */
  role: RoleDefinition | undefined;
  onClose: (how: SheetClosed) => void;
  onSeeAll: () => void;
}) {
  const cache = useStaffCache(orgId);
  const queryClient = useQueryClient();
  const onFailure = useAdminFailure(orgId);
  const [confirm, setConfirm] = useState<"swap" | "remove" | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const name = fullName(entry);
  const positions = role?.positions ?? null;
  const head = (team.staff ?? []).find(
    (e): e is Member =>
      e.kind === "member" &&
      e.roleKey === entry.roleKey &&
      e.position === "head" &&
      e.assignmentId !== entry.assignmentId,
  );

  const done = async (updated: SeasonDetail, notice: string) => {
    await cache.changed(updated);
    postTeamNotice(team.id, notice);
    announce(notice);
    onClose("written");
  };
  const failed = (error: unknown) => {
    setConfirm(null);
    if (isApiError(error, "edit_conflict") && error.editConflict) {
      setConflict({
        changedBy: error.editConflict.changedBy,
        changedAt: error.editConflict.changedAt,
      });
      cache.conflicted(error.editConflict);
    } else if (isApiError(error, "gone")) {
      const text = SHEET_TEXT.gone(name);
      postTeamNotice(team.id, text);
      announce(text);
      void queryClient.invalidateQueries({ queryKey: queryKeys.season(orgId, seasonId) });
      void cache.staleStaff();
      onClose("gone");
    } else {
      setFailure(error);
      onFailure(error);
    }
  };
  const begin = () => {
    setConflict(null);
    setFailure(null);
  };

  const position = useMutation({
    mutationFn: (to: "head" | "assistant") =>
      staffApi.position(orgId, seasonId, team.id, entry.assignmentId, {
        expectedVersion: entry.version,
        position: to,
        expectedHeadAssignmentId: to === "head" ? (head?.assignmentId ?? null) : null,
      }),
    onSuccess: (updated, to) => {
      const phrase = role ? positionPhrase(role, to) : "";
      return done(updated, NOTICE.madeHead(name, to === "head" ? phrase : withArticle(phrase)));
    },
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: () =>
      staffApi.unassign(orgId, seasonId, team.id, entry.assignmentId, entry.version),
    onSuccess: (updated) => done(updated, NOTICE.removedFromTeam(name)),
    onError: failed,
  });

  const makeHead = () => {
    begin();
    if (head) setConfirm("swap");
    else position.mutate("head");
  };

  return (
    <>
      <Modal
        transparent
        animationType="fade"
        visible={confirm === null}
        onRequestClose={() => onClose("dismissed")}
      >
        <SheetBody
          title={SHEET.title(name, team.name)}
          conflict={conflict}
          failure={failure}
          canHead={positions && entry.position === "assistant" ? positions.head : null}
          canAssistant={positions && entry.position === "head" ? positions.assistant : null}
          busy={position.isPending}
          onHead={makeHead}
          onAssistant={() => {
            begin();
            position.mutate("assistant");
          }}
          onRemove={() => {
            begin();
            setConfirm("remove");
          }}
          onSeeAll={onSeeAll}
          onClose={() => onClose("dismissed")}
          seeAllFirst={firstNameOf(name)}
        />
      </Modal>
      {positions && head ? (
        <ConfirmDialog
          visible={confirm === "swap"}
          testIDPrefix="staff-swap"
          title={SHEET.swapTitle(fullName(head), name, positions)}
          message={SHEET_TEXT.swapNote(firstNameOf(fullName(head)), team.name)}
          confirmLabel={SHEET.swapConfirm(positions.head)}
          cancelLabel={TEAM_FORM.cancel}
          onConfirm={() => position.mutate("head")}
          onCancel={() => setConfirm(null)}
        />
      ) : null}
      <ConfirmDialog
        visible={confirm === "remove"}
        testIDPrefix="staff-remove"
        title={SHEET.removeTitle(name, team.name)}
        message={SHEET.removeMessage(name)}
        confirmLabel={SHEET.removeConfirm}
        cancelLabel={TEAM_FORM.cancel}
        destructive
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}
