import type { AdminInviteRow, AdminRow, OrgDetail } from "@sm/contracts";
import type { ComponentRef, RefObject } from "react";
import { View } from "react-native";
import { initialsOf } from "@/features/common/format";
import { Avatar, Button, Card, Heading, makeStyles, Row, Text } from "@/ui";

const useStyles = makeStyles((t) => ({ list: { gap: t.space.sm } }));

export type AdminsCardNav = {
  openAdmin: (row: AdminRow) => void;
  /** A pending invite opens its action sheet; an accepted one opens the confirm screen. */
  openInvite: (invite: AdminInviteRow) => void;
  /** Absent when the org offers no admin role to invite (the button is then hidden). */
  invite?: (() => void) | undefined;
};

/** First name, then last name (the list order the flows rely on). */
function sortedAdmins(admins: readonly AdminRow[]): AdminRow[] {
  return [...admins].sort(
    (a, b) => a.firstName.localeCompare(b.firstName) || a.lastName.localeCompare(b.lastName),
  );
}

function adminSubtitle(a: AdminRow): string {
  return a.secondStep === "set_up"
    ? "Second sign-in step set up"
    : "Second sign-in step not set up yet";
}

const INVITE_PENDING_WORDS = "Invited, pending";
const INVITE_PENDING_STATUS = "Invite pending";

const isAwaiting = (invite: AdminInviteRow): boolean => invite.status === "awaiting_confirmation";

/** What the row says under the name: an accepted invite says what to do; a pending one says it in a status label instead. */
const inviteSubtitle = (invite: AdminInviteRow): string | undefined =>
  isAwaiting(invite) ? "Accepted, tap to confirm" : undefined;

/** The spoken label, as it always was: the name, then "Accepted, tap to confirm" or "Invited, pending". */
const inviteLabel = (invite: AdminInviteRow): string =>
  `${invite.inviteeName}, ${inviteSubtitle(invite) ?? INVITE_PENDING_WORDS}`;

/** The Admins card of org page 5A: admins, the invites still open, and the invite button with its limit. */
export function AdminsCard({
  org,
  go,
  headingRef,
}: {
  org: OrgDetail;
  go: AdminsCardNav;
  /** The card's heading, for a page opened at this card (020 FR-007). */
  headingRef?: RefObject<unknown>;
}) {
  const styles = useStyles();
  const canManage = org.permissions.includes("staff.manage");
  const atLimit = !org.can.invite;
  return (
    <Card testID="org-admins-card">
      <Heading
        ref={headingRef as RefObject<ComponentRef<typeof Heading>> | undefined}
        level="heading"
        testID="org-admins-heading"
      >
        Admins
      </Heading>
      <View style={styles.list}>
        {sortedAdmins(org.admins).map((a) => {
          const name = `${a.firstName} ${a.lastName}`;
          return (
            <Row
              key={a.membershipId}
              testID="org-admin-row"
              title={a.isMe ? `${name} (you)` : name}
              subtitle={adminSubtitle(a)}
              leading={<Avatar initials={initialsOf(name)} label={name} />}
              onPress={() => go.openAdmin(a)}
            />
          );
        })}
        {org.openInvites.map((i) => (
          <Row
            key={i.inviteId}
            testID="org-invite-row"
            title={i.inviteeName}
            accessibilityLabel={inviteLabel(i)}
            subtitle={inviteSubtitle(i)}
            {...(isAwaiting(i)
              ? null
              : { status: { tone: "warning", text: INVITE_PENDING_STATUS } })}
            leading={<Avatar initials={initialsOf(i.inviteeName)} label={i.inviteeName} />}
            onPress={() => go.openInvite(i)}
          />
        ))}
      </View>
      {canManage && go.invite ? (
        <Button
          label="Invite a co-admin"
          testID="org-invite-button"
          disabled={atLimit}
          onPress={go.invite}
        />
      ) : null}
      {canManage && go.invite && atLimit ? (
        <Text variant="caption" tone="muted" testID="org-invite-limit">
          {`An organization can have up to ${org.limits.maxAdminsAndInvites} admins and pending invites.`}
        </Text>
      ) : null}
    </Card>
  );
}
