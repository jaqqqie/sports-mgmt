import { LeagueClubsScreen } from "@/features/clubs/LeagueClubsScreen";
import { useStringParam } from "@/features/common/params";

/** A public league's page (046). */
export default function LeagueClubsRoute() {
  const leagueId = useStringParam("leagueId");
  return <LeagueClubsScreen key={leagueId} leagueId={leagueId} />;
}
