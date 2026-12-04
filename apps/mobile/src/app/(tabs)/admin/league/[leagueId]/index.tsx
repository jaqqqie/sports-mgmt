import { LeaguePage } from "@/features/admin/LeaguePage";
import { useStringParam } from "@/features/common/params";

/** League page H1 (pushed from the Admin root list, or opened from a link: `/admin/league/<id>`). */
export default function LeagueRoute() {
  return <LeaguePage leagueId={useStringParam("leagueId")} />;
}
