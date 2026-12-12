import { CoachTeamPage } from "@/features/coach/CoachTeamPage";
import { useStringParam } from "@/features/common/params";

/** The coach's read-only team page (`/(tabs)/admin/teams/[teamId]`). */
export default function CoachTeamRoute() {
  return <CoachTeamPage teamId={useStringParam("teamId")} />;
}
