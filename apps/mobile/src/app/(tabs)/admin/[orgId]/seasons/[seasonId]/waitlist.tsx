import { useStringParam } from "@/features/common/params";
import { WaitlistSettings } from "@/features/waitlist/WaitlistSettings";

/** A season's waitlist switches (050). */
export default function WaitlistRoute() {
  return <WaitlistSettings orgId={useStringParam("orgId")} seasonId={useStringParam("seasonId")} />;
}
