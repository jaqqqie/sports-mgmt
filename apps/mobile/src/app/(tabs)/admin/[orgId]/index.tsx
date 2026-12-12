import { OrgPage } from "@/features/admin/OrgPage";
import { useStringParam } from "@/features/common/params";

/** Org page 5A (pushed from the Manage root, today's org list, or a notice: target `admin_org`). `section=admins`: opened at the Admins card (020). */
export default function OrgRoute() {
  const section = useStringParam("section");
  return (
    <OrgPage
      orgId={useStringParam("orgId")}
      section={section === "admins" ? "admins" : undefined}
    />
  );
}
