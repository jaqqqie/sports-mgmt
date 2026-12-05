import { useStringParam } from "@/features/common/params";
import { RegistrationsList } from "@/features/registration/RegistrationsList";

/** The season's registrations by division (009, US2-2). */
export default function RegistrationsRoute() {
  return (
    <RegistrationsList
      orgId={useStringParam("orgId")}
      seasonId={useStringParam("seasonId")}
      focusGroup={useStringParam("focusGroup")}
    />
  );
}
