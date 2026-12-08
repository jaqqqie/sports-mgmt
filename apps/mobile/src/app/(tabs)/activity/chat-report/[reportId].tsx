import { ReportPage } from "@/features/chat/ReportPage";
import { useStringParam } from "@/features/common/params";

/** A chat report for an admin (US6-4), opened from its Activity notice; `?orgId=` names the org. */
export default function ChatReportRoute() {
  return <ReportPage orgId={useStringParam("orgId")} reportId={useStringParam("reportId")} />;
}
