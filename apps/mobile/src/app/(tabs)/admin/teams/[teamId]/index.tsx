import { CoachTeamPage } from "@/features/coach/CoachTeamPage";
import { useStringParam } from "@/features/common/params";

/** The coach's read-only team page (`/(tabs)/admin/teams/[teamId]`). `section=roster`: opened at the Roster card (020). */
export default function CoachTeamRoute() {
  const section = useStringParam("section");
  return (
    <CoachTeamPage
      teamId={useStringParam("teamId")}
      section={section === "roster" ? "roster" : undefined}
    />
  );
}
