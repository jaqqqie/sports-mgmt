import { useStringParam } from "@/features/common/params";
import { SignUpPage } from "@/features/registration/SignUpPage";

/** The season sign-up (link) page, opened by a registration link over the Kids tab (009, US1-2). */
export default function SignUpRoute() {
  return <SignUpPage code={useStringParam("c")} />;
}
