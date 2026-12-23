import { useStringParam } from "@/features/common/params";
import { ChildDetailsScreen } from "@/features/registration/ChildDetailsScreen";

/** A child's details (047): address, emergency contacts, health, doctor, insurance and school. */
export default function ChildDetailsRoute() {
  return <ChildDetailsScreen childId={useStringParam("childId")} />;
}
