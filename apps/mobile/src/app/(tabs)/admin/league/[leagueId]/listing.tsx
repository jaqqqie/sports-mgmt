import { ListingScreen } from "@/features/clubs/ListingScreen";
import { useStringParam } from "@/features/common/params";

/** "Who can find us" for a league (046). */
export default function LeagueListingRoute() {
  const leagueId = useStringParam("leagueId");
  return <ListingScreen key={leagueId} owner={{ kind: "league", id: leagueId }} />;
}
