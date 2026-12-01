/** Stand-in for `@/auth/supabase`: `getAuth()` is the fake auth the test's FakeApi owns. */
import { getFakeAuth } from "../auth";

export const getAuth = () => getFakeAuth();
export const wireAuthRefresh = () => () => {};
