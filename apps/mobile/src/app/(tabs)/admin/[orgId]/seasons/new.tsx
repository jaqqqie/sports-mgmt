import { useStringParam } from "@/features/common/params";
import { NewSeasonWizard } from "@/features/seasons/NewSeasonWizard";

/** New season: the two-step wizard (plan D11). */
export default function NewSeason() {
  return <NewSeasonWizard orgId={useStringParam("orgId")} />;
}
