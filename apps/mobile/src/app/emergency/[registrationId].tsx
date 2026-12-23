import { useLocalSearchParams } from "expo-router";
import { EmergencyPlayerPage } from "@/features/emergency/PlayerPage";

export default function EmergencyPlayerRoute() {
  const { registrationId } = useLocalSearchParams<{ registrationId: string }>();
  return <EmergencyPlayerPage registrationId={registrationId} />;
}
