import type { LeagueMember } from "@sm/contracts";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { Button, makeStyles, Row } from "@/ui";
import { CLUBS } from "./wording";

const useStyles = makeStyles((t) => ({ club: { gap: t.space.xs } }));

/**
 * 051 A4: a league's club. For a league admin who may add clubs, one that never had an admin says so, with a way to invite one
 * (or invite again).
 */
export function ClubMemberRow({
  leagueId,
  member,
  canInvite,
}: {
  leagueId: string;
  member: LeagueMember;
  canInvite: boolean;
}) {
  const styles = useStyles();
  const router = useRouter();
  const admin = canInvite ? member.admin : null;
  const invited = admin?.state === "invited";
  const label = invited ? CLUBS.inviteAgain : CLUBS.invite;
  return (
    <View style={styles.club}>
      <Row
        testID="league-member-row"
        title={member.name}
        subtitle={admin ? (invited ? CLUBS.invited(admin.inviteeName) : CLUBS.noAdmin) : undefined}
      />
      {admin ? (
        <Button
          variant="secondary"
          label={label}
          accessibilityLabel={`${label}, ${member.name}`}
          testID={`league-club-invite-${member.id}`}
          onPress={() =>
            router.push({
              pathname: "/(tabs)/admin/league/[leagueId]/club-invite",
              params: { leagueId, orgId: member.id },
            })
          }
        />
      ) : null}
    </View>
  );
}
