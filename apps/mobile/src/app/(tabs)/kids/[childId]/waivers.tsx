import { useStringParam } from "@/features/common/params";
import { FamilyWaiversScreen } from "@/features/waivers/FamilyWaiversScreen";

/** A family's signed waivers of one sign-up (049). */
export default function FamilyWaiversRoute() {
  return (
    <FamilyWaiversScreen
      childId={useStringParam("childId")}
      registrationId={useStringParam("registrationId")}
    />
  );
}
