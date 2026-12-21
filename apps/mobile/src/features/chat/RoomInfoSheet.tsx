import type { ChatRoomHeader } from "@sm/contracts";
import { chatTagLabel } from "@sm/domain";
import { useRef } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { AlertText } from "@/features/common/errors";
import { Button, Heading, Sheet, SwitchRow, Text } from "@/ui";
import type { ChatPeopleData } from "./chatApi";
import { INFO } from "./wording";

/**
 * Room info (spec US1-9, M2, CH11): the team and season, the Coaches by name and tag, the Admins who have posted by name, the families as
 * a COUNT (never names, FR-026), and the Mute switch (FR-018; absent when the server says the adult can't mute, FR-003). Focus starts on
 * the team name; the room returns it to the header's title on Close.
 */
export function RoomInfoSheet({
  header,
  people,
  muted,
  error,
  onMute,
  onClose,
}: {
  header: ChatRoomHeader;
  people: ChatPeopleData | undefined;
  muted: boolean;
  /** Why the last change of Mute failed. */
  error: string | null;
  onMute: (next: boolean) => void;
  onClose: () => void;
}) {
  const headingRef = useRef(null);
  useFocusWhenReady(headingRef, true);
  return (
    <Sheet testID="chat-info" onClose={onClose}>
      <Heading ref={headingRef} level="heading" testID="chat-info-heading">
        {header.team.name}
      </Heading>
      <Text tone="muted" testID="chat-info-season">
        {header.season.name}
      </Text>
      {people ? (
        <>
          <Heading level="heading" testID="chat-info-coaches-heading">
            {INFO.coaches}
          </Heading>
          {people.coaches.map((p) => (
            <Text key={p.adultId} testID={`chat-info-coach-${p.adultId}`}>
              {`${p.name}, ${chatTagLabel(p)}`}
            </Text>
          ))}
          {people.admins.length > 0 ? (
            <>
              <Heading level="heading" testID="chat-info-admins-heading">
                {INFO.admins}
              </Heading>
              {people.admins.map((p) => (
                <Text key={p.adultId} testID={`chat-info-admin-${p.adultId}`}>
                  {p.name}
                </Text>
              ))}
            </>
          ) : null}
        </>
      ) : null}
      <Text testID="chat-info-families">{INFO.families(header.familyCount)}</Text>
      {header.can.mute ? (
        <SwitchRow
          label={INFO.mute}
          description={INFO.muteHint}
          value={muted}
          onValueChange={onMute}
          testID="chat-info-mute"
        />
      ) : null}
      {error ? <AlertText message={error} testID="chat-info-error" /> : null}
      <Button variant="secondary" label={INFO.close} onPress={onClose} testID="chat-info-close" />
    </Sheet>
  );
}
