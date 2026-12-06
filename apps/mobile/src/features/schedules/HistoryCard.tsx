import { historyLine } from "@sm/domain";
import { Card, Heading, Text } from "@/ui";
import type { HistoryEntry } from "./scheduleApi";
import { EVENT } from "./wording";

/**
 * The event's History (US3-2, FR-009; admin only): who added, changed and cancelled it, oldest first, "You" for the caller's own.
 * Absent when the server sent none (coaches and guardians get `history: null`).
 */
export function HistoryCard({ history }: { history: readonly HistoryEntry[] }) {
  return (
    <Card testID="history-card">
      <Heading level="heading" testID="history-heading">
        {EVENT.history}
      </Heading>
      {history.map((h, i) => (
        <Text key={`${h.at}-${h.action}-${h.actor.name}`} testID={`history-row-${i}`}>
          {historyLine(h)}
        </Text>
      ))}
    </Card>
  );
}
