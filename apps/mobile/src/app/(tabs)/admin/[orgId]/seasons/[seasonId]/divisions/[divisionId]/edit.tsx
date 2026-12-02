import { useStringParam } from "@/features/common/params";
import { DivisionForm } from "@/features/seasons/DivisionForm";

/** Edit a division (004, US2/US3). */
export default function EditDivision() {
  return (
    <DivisionForm
      orgId={useStringParam("orgId")}
      seasonId={useStringParam("seasonId")}
      divisionId={useStringParam("divisionId")}
    />
  );
}
