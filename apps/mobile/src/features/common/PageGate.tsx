import { useIsFocused } from "expo-router";
import { type ReactNode, useCallback, useEffect, useState } from "react";

/** Tells `PageGate` that its gate has let the page through (the gate renders this only then). */
function Opened({ onOpen, children }: { onOpen: () => void; children: ReactNode }) {
  useEffect(onOpen, [onOpen]);
  return <>{children}</>;
}

/**
 * A stack's gate (a one-time notifications ask) in front of each page, one at a time (015, research R2): a link, notice or push to a
 * deep page keeps the root mounted underneath it, and two gates would run two asks. A page that is not in front and has not let its
 * page through has no gate mounted at all; it mounts one when it comes to the front, which reads the answers kept on the phone (not
 * state kept by an earlier gate), so an answered ask never comes back on Back. A page that has opened keeps its gate and page.
 */
export function PageGate({
  gate,
  children,
}: {
  gate: (page: ReactNode) => ReactNode;
  children: ReactNode;
}) {
  const focused = useIsFocused();
  const [opened, setOpened] = useState(false);
  const markOpened = useCallback(() => setOpened(true), []);
  if (!focused && !opened) return null;
  return <>{gate(<Opened onOpen={markOpened}>{children}</Opened>)}</>;
}
