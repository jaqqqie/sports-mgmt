import { typingLine } from "@sm/domain";
import { useEffect, useRef } from "react";
import { announce } from "@/a11y/announce";
import { Text } from "@/ui";

/**
 * "Luis Ortega is typing…" above the composer (spec US3-3): a polite live region, and announced once per sentence (a typing message
 * every two seconds keeps the same sentence alive without being read again). Renders nothing when nobody is typing.
 */
export function TypingLine({ names }: { names: string[] }) {
  const line = names.length === 0 ? null : typingLine(names);
  const said = useRef<string | null>(null);
  useEffect(() => {
    if (line === null) {
      said.current = null;
      return;
    }
    if (said.current !== line) {
      said.current = line;
      announce(line);
    }
  }, [line]);
  if (line === null) return null;
  return (
    <Text variant="caption" tone="muted" accessibilityLiveRegion="polite" testID="chat-typing">
      {line}
    </Text>
  );
}
