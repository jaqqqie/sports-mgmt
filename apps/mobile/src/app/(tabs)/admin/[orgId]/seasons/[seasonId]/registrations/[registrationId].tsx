import { useStringParam } from "@/features/common/params";
import { RegistrationView } from "@/features/registration/RegistrationView";

/** One registration: what the org sees, place or move, remove (009, US2-3..5, US3-3). */
export default function RegistrationRoute() {
  return (
    <RegistrationView
      orgId={useStringParam("orgId")}
      seasonId={useStringParam("seasonId")}
      registrationId={useStringParam("registrationId")}
      fromTeam={useStringParam("origin") === "team"}
    />
  );
}
