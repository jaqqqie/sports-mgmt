import type { ChildDetail, GuardianView, OpenInviteView } from "@sm/contracts";
import { relationshipLabel } from "@sm/domain";
import { View } from "react-native";
import { initialsOf } from "@/features/common/format";
import { Avatar, Button, ListItem, makeStyles } from "@/ui";

const useStyles = makeStyles((t) => ({
  list: { gap: t.space.md },
  row: { gap: t.space.sm },
  actions: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
}));

type Navigate = {
  remove: (g: GuardianView) => void;
  handOff: (g: GuardianView) => void;
  openInvite: (i: OpenInviteView) => void;
};

function guardianSubtitle(g: GuardianView): string {
  const relationship = relationshipLabel(g.relationship);
  return g.role === "managing" ? `${relationship} · Managing guardian` : relationship;
}

function GuardianRow({
  child,
  guardian,
  go,
}: {
  child: ChildDetail;
  guardian: GuardianView;
  go: Navigate;
}) {
  const styles = useStyles();
  const name = `${guardian.firstName} ${guardian.lastName}`;
  const title = guardian.isMe ? `${name} (you)` : name;
  const subtitle = guardianSubtitle(guardian);
  // Controls follow `can.*` (US2-10); never on yourself, and the managing guardian can't be removed.
  const canRemove = child.can.removeGuardians && !guardian.isMe && guardian.role !== "managing";
  const canHandOff = child.can.handOff && !guardian.isMe;
  return (
    <View style={styles.row}>
      <ListItem
        testID={`guardian-row-${guardian.guardianshipId}`}
        title={title}
        subtitle={subtitle}
        leading={<Avatar initials={initialsOf(name)} label={name} />}
      />
      {canRemove || canHandOff ? (
        <View style={styles.actions}>
          {canHandOff ? (
            <Button
              variant="secondary"
              label={`Make ${guardian.firstName} managing`}
              testID={`guardian-handoff-${guardian.guardianshipId}`}
              onPress={() => go.handOff(guardian)}
            />
          ) : null}
          {canRemove ? (
            <Button
              variant="secondary"
              label={`Remove ${guardian.firstName}`}
              testID={`guardian-remove-${guardian.guardianshipId}`}
              onPress={() => go.remove(guardian)}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function inviteSubtitle(invite: OpenInviteView, managing: boolean): string {
  const relationship = relationshipLabel(invite.relationship);
  if (invite.status === "awaiting_confirmation") {
    return managing
      ? `${relationship} · Accepted, tap to confirm`
      : `${relationship} · Accepted, waiting for confirmation`;
  }
  return `${relationship} · Invited, pending`;
}

/** Guardians, then the invites still open (only the managing guardian can act on those). */
export function GuardianList({ child, go }: { child: ChildDetail; go: Navigate }) {
  const styles = useStyles();
  const managing = child.myRole === "managing";
  return (
    <View style={styles.list}>
      {child.guardians.map((g) => (
        <GuardianRow key={g.guardianshipId} child={child} guardian={g} go={go} />
      ))}
      {child.openInvites.map((invite) => (
        <ListItem
          key={invite.inviteId}
          testID={`invite-row-${invite.inviteId}`}
          title={invite.inviteeName}
          subtitle={inviteSubtitle(invite, managing)}
          leading={<Avatar initials={initialsOf(invite.inviteeName)} label={invite.inviteeName} />}
          {...(managing ? { onPress: () => go.openInvite(invite) } : null)}
        />
      ))}
    </View>
  );
}
