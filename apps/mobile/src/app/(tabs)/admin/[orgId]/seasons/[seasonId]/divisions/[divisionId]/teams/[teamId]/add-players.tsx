import { useStringParam } from "@/features/common/params";
import { AddPlayersPage } from "@/features/rosters/AddPlayersPage";

/** Add players to this team (010): the division's registrations with no team or on another team, ticked and saved at once. */
export default function AddPlayersRoute() {
  return (
    <AddPlayersPage
      orgId={useStringParam("orgId")}
      seasonId={useStringParam("seasonId")}
      divisionId={useStringParam("divisionId")}
      teamId={useStringParam("teamId")}
    />
  );
}
