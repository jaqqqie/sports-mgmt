import { useStringParam } from "@/features/common/params";
import { ClubPapersScreen } from "@/features/waivers/ClubPapersScreen";

/** One sign-up's signed waivers, as the club reads them (049). */
export default function ClubPapersRoute() {
  return (
    <ClubPapersScreen
      orgId={useStringParam("orgId")}
      seasonId={useStringParam("seasonId")}
      registrationId={useStringParam("registrationId")}
    />
  );
}
