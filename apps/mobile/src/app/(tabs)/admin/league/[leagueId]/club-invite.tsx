import { useStringParam } from "@/features/common/params";
import { ClubInviteScreen } from "@/features/start/ClubInviteScreen";

/** 051 A4: invite, or invite again, who runs a club of the league. */
export default function ClubInvite() {
  return <ClubInviteScreen leagueId={useStringParam("leagueId")} orgId={useStringParam("orgId")} />;
}
