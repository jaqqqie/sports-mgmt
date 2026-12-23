import { ListingScreen } from "@/features/clubs/ListingScreen";
import { useStringParam } from "@/features/common/params";

/** "Who can find us" for a club (046). */
export default function OrgListingRoute() {
  const orgId = useStringParam("orgId");
  return <ListingScreen key={orgId} owner={{ kind: "org", id: orgId }} />;
}
