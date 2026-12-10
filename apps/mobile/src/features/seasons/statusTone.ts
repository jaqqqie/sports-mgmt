import type { SeasonStatus } from "@sm/contracts";

/** The tint of a season's status label: Current is the one that matters now, Ended has gone quiet. */
export function seasonTone(status: SeasonStatus): "positive" | "info" | "neutral" {
  switch (status) {
    case "current":
      return "positive";
    case "upcoming":
      return "info";
    case "ended":
      return "neutral";
  }
}
