import type { Division } from "@sm/contracts";
import { AlertText } from "@/features/common/errors";
import { RadioGroup, RadioOption } from "@/ui";
import { TEAM_FORM } from "./wording";

export function DivisionChoice({
  divisions,
  value,
  onChange,
  error,
}: {
  divisions: Division[];
  value: string;
  onChange: (divisionId: string) => void;
  error?: string | undefined;
}) {
  return (
    <>
      <RadioGroup label={TEAM_FORM.division} testID="team-division-choice">
        {divisions.map((d) => (
          <RadioOption
            key={d.id}
            testID="team-division-option"
            label={d.name}
            selected={d.id === value}
            onPress={() => onChange(d.id)}
          />
        ))}
      </RadioGroup>
      {error ? <AlertText message={error} testID="team-division-error" /> : null}
    </>
  );
}
