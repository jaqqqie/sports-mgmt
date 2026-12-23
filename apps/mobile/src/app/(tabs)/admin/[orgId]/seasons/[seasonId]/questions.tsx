import { useStringParam } from "@/features/common/params";
import { QuestionsScreen } from "@/features/registration/QuestionsScreen";

/** What a season's sign-up asks (047). */
export default function QuestionsRoute() {
  return <QuestionsScreen orgId={useStringParam("orgId")} seasonId={useStringParam("seasonId")} />;
}
