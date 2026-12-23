import { ClubScreen } from "@/features/clubs/ClubScreen";
import { useStringParam } from "@/features/common/params";

/** A public club's page (046). */
export default function ClubRoute() {
  const orgId = useStringParam("orgId");
  return <ClubScreen key={orgId} orgId={orgId} />;
}
