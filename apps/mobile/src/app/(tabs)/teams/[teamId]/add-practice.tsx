import { useStringParam } from "@/features/common/params";
import { AddEventPage } from "@/features/schedules/AddEventPage";

/** Add practice (011): the head coach's form, a full-screen form over the team page. */
export default function AddPracticeRoute() {
  return <AddEventPage scope={{ kind: "teams", teamId: useStringParam("teamId") }} />;
}
