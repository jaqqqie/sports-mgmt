import { useStringParam } from "@/features/common/params";
import { PaymentPage } from "@/features/fees/PaymentPage";

/** One registration's payment: history, Mark as paid, Undo mark paid (013, US1: A4). */
export default function PaymentRoute() {
  return (
    <PaymentPage
      orgId={useStringParam("orgId")}
      seasonId={useStringParam("seasonId")}
      registrationId={useStringParam("registrationId")}
    />
  );
}
