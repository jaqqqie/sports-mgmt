import { useStringParam } from "@/features/common/params";
import { NewSeasonWizard } from "@/features/seasons/NewSeasonWizard";

/** New season: the two-step wizard (plan D11). `first` (051): opened right after the club was started. */
export default function NewSeason() {
  return (
    <NewSeasonWizard orgId={useStringParam("orgId")} first={useStringParam("first") === "1"} />
  );
}
