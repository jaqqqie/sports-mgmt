import { useStringParam } from "@/features/common/params";
import { SeasonPage } from "@/features/seasons/SeasonPage";

/** Season page: divisions, Add a division (004, US1). `focus=fees` (013, back from Stripe's onboarding) scrolls to the Fees card. */
export default function SeasonRoute() {
  return (
    <SeasonPage
      orgId={useStringParam("orgId")}
      seasonId={useStringParam("seasonId")}
      focus={useStringParam("focus")}
    />
  );
}
