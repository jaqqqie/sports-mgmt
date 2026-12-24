import { Stack } from "expo-router";
import { useStackScreenOptions } from "@/ui";

/** The signed-out flow: email, code, and the under-18 end screen. */
export default function AuthLayout() {
  const options = useStackScreenOptions();
  return (
    <Stack screenOptions={{ ...options, headerShown: false }}>
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="create-account" />
      <Stack.Screen name="code" options={{ headerShown: true, title: "" }} />
      <Stack.Screen name="under-18" options={{ gestureEnabled: false }} />
    </Stack>
  );
}
