import { useStringParam } from "@/features/common/params";
import { ArchivedSeasons } from "@/features/seasons/ArchivedSeasons";

/** Archived seasons (004, US3). */
export default function ArchivedRoute() {
  return <ArchivedSeasons orgId={useStringParam("orgId")} />;
}
