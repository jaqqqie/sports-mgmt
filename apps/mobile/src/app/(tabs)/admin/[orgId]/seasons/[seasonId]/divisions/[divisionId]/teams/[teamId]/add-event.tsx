import { useStringParam } from "@/features/common/params";
import { AddEventPage } from "@/features/schedules/AddEventPage";

/** Add event (011): a game or practice for this team, a full-screen form over the team page. */
export default function AddEventRoute() {
  return (
    <AddEventPage
      scope={{
        kind: "admin",
        orgId: useStringParam("orgId"),
        seasonId: useStringParam("seasonId"),
        divisionId: useStringParam("divisionId"),
        teamId: useStringParam("teamId"),
      }}
    />
  );
}
