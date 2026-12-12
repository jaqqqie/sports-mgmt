import { AdminRoot } from "@/features/admin/AdminRoot";

/** Today's Admin root (organizations and leagues), behind the two-step check: the row of a coach who is also an admin opens it. */
export default function AdminOrgs() {
  // A pushed page with a native header (Back to My teams): no status-bar spacer.
  return <AdminRoot root={false} />;
}
