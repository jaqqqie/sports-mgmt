import { useStringParam } from "@/features/common/params";
import { DivisionForm } from "@/features/seasons/DivisionForm";

/** Add a division (004, US1). */
export default function NewDivision() {
  return <DivisionForm orgId={useStringParam("orgId")} seasonId={useStringParam("seasonId")} />;
}
