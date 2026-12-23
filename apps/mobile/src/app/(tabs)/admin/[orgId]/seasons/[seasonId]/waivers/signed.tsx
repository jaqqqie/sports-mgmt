import { useStringParam } from "@/features/common/params";
import { WhoSignedScreen } from "@/features/waivers/WhoSignedScreen";

/** Who signed a season's waivers (049). */
export default function WhoSignedRoute() {
  return <WhoSignedScreen orgId={useStringParam("orgId")} seasonId={useStringParam("seasonId")} />;
}
