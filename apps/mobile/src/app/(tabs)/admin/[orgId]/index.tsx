import { OrgPage } from "@/features/admin/OrgPage";
import { useStringParam } from "@/features/common/params";

/** Org page 5A (pushed from the org list, or from a notice: target `admin_org`). */
export default function OrgRoute() {
  return <OrgPage orgId={useStringParam("orgId")} />;
}
