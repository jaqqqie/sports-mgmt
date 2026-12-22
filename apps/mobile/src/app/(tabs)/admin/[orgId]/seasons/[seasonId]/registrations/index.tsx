import { SignUpsTab } from "@/features/adminMode/SignUpsTab";
import { useTabPage } from "@/features/adminMode/tabPage";
import { useStringParam } from "@/features/common/params";
import { RegistrationsList } from "@/features/registration/RegistrationsList";

/** The season's registrations by division (009, US2-2); also admin mode's Sign-ups tab (038). `filter=none`: opened at No team. */
export default function RegistrationsRoute() {
  const tab = useTabPage();
  const seasonId = useStringParam("seasonId");
  const props = {
    orgId: useStringParam("orgId"),
    seasonId,
    focusGroup: useStringParam("focusGroup"),
    initialFilter: useStringParam("filter") === "none" ? "none" : "all",
  } as const;
  return tab ? <SignUpsTab key={seasonId} {...props} /> : <RegistrationsList {...props} />;
}
