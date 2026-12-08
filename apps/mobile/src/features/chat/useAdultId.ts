import { useSession } from "@/auth/session";

/** The signed-in adult's id (the auth user id), or null until the session has loaded: the key of the room's drafts. */
export function useAdultId(): string | null {
  const session = useSession();
  return session.status === "signedIn" ? session.session.user.id : null;
}
