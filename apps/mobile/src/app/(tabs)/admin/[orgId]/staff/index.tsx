import { PeopleTab } from "@/features/adminMode/PeopleTab";
import { useTabPage } from "@/features/adminMode/tabPage";
import { useStringParam } from "@/features/common/params";
import { StaffPage } from "@/features/staff/StaffPage";

/** The org's staff, by role or by team (006, US4); also admin mode's People tab (038). `view=team`: opened by team. */
export default function StaffRoute() {
  const tab = useTabPage();
  const orgId = useStringParam("orgId");
  const initialView = useStringParam("view") === "team" ? "team" : "role";
  return tab ? (
    <PeopleTab key={orgId} orgId={orgId} initialView={initialView} />
  ) : (
    <StaffPage orgId={orgId} initialView={initialView} />
  );
}
