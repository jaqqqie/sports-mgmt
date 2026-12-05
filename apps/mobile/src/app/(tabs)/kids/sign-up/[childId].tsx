import { useStringParam } from "@/features/common/params";
import { RegisterForm } from "@/features/registration/RegisterForm";

/** The register form for one child, opened from the link page (009, US1-4..6). */
export default function RegisterRoute() {
  return <RegisterForm childId={useStringParam("childId")} code={useStringParam("c")} />;
}
