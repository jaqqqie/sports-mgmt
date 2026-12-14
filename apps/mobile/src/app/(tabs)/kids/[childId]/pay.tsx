import { useStringParam } from "@/features/common/params";
import { PayStep } from "@/features/fees/PayStep";

/** The pay step (013): `kids/<childId>/pay?registrationId=<id>&from=register|child`. */
export default function Pay() {
  const childId = useStringParam("childId");
  const registrationId = useStringParam("registrationId");
  const from = useStringParam("from");
  return <PayStep childId={childId} registrationId={registrationId} from={from} />;
}
