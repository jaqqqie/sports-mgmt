import { useLocalSearchParams } from "expo-router";

/** One route param as a string ("" when absent). Expo Router may hand over an array. */
export function useStringParam(name: string): string {
  const params = useLocalSearchParams() as Record<string, string | string[] | undefined>;
  const value = params[name];
  return (Array.isArray(value) ? value[0] : value) ?? "";
}
