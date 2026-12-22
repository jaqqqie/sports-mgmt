import { createContext, useContext } from "react";
import type { AdminTab } from "./tabs";

/** Which admin tab this page is the first page of (set by the admin stack's layout); null when it was pushed over another page. */
export const TabPageContext = createContext<AdminTab | null>(null);
export const useTabPage = (): AdminTab | null => useContext(TabPageContext);
