import { useLocalSearchParams } from "expo-router";
import { EmergencyListPage } from "@/features/emergency/ListPage";

export default function EmergencyList() {
  const { teamId } = useLocalSearchParams<{ teamId?: string }>();
  return <EmergencyListPage teamId={teamId} />;
}
