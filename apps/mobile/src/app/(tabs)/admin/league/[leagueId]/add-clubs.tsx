import { useStringParam } from "@/features/common/params";
import { AddClubsScreen } from "@/features/start/AddClubsScreen";

/** 051 A4: "Add your clubs" after starting a league (`new`), and "Add a club" from its page. */
export default function AddClubs() {
  return (
    <AddClubsScreen leagueId={useStringParam("leagueId")} isNew={useStringParam("new") === "1"} />
  );
}
