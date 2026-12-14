import { useStringParam } from "@/features/common/params";
import { PaymentsPage } from "@/features/fees/PaymentsPage";

/** Who has paid this season (013, US1: A3). */
export default function PaymentsRoute() {
  return <PaymentsPage orgId={useStringParam("orgId")} seasonId={useStringParam("seasonId")} />;
}
