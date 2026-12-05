import { useStringParam } from "@/features/common/params";
import { RegistrationSheet } from "@/features/registration/RegistrationSheet";

/** The Open registration / Change close date sheet (009, US1-1, US3-6); `mode` is `open` or `close-date`. A modal, declared in `admin/_layout.tsx`. */
export default function RegistrationSheetRoute() {
  const mode = useStringParam("mode") === "close-date" ? "close-date" : "open";
  return (
    <RegistrationSheet
      orgId={useStringParam("orgId")}
      seasonId={useStringParam("seasonId")}
      mode={mode}
    />
  );
}
