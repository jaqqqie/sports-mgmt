import { useStringParam } from "@/features/common/params";
import { SignUpPage } from "@/features/registration/SignUpPage";

/** A season's sign-up, all three steps, opened by a registration link over the Family tab (009, 037). */
export default function SignUpRoute() {
  return <SignUpPage code={useStringParam("c")} />;
}
