import { useStringParam } from "@/features/common/params";
import { WaiversScreen } from "@/features/waivers/WaiversScreen";

/** A season's waivers (049). */
export default function WaiversRoute() {
  return <WaiversScreen orgId={useStringParam("orgId")} seasonId={useStringParam("seasonId")} />;
}
