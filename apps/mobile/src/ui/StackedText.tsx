import type { ReactNode } from "react";
import { Text } from "./Text";

/**
 * A name and the line under it as ONE text run ("Noah Adams", a line break, "Grade 3 · Age 8"), so a screen reader and a test
 * read it as one phrase with the break between the two, not "Noah AdamsGrade 3". The second line is the smaller, muted caption.
 */
export function StackedText({ title, subtitle }: { title: string; subtitle: string }): ReactNode {
  return (
    <Text variant="body" importantForAccessibility="no">
      {title}
      {"\n"}
      <Text variant="caption" tone="muted">
        {subtitle}
      </Text>
    </Text>
  );
}
