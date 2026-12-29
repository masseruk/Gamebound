import type { ChallengeState } from "@/db/schema";
import { UserError } from "@/lib/errors";

export type ChallengeEvent = "generate" | "reroll" | "select" | "complete" | "abandon" | "stop" | "month_end";

/**
 * Every permitted move. The same pairs are enforced by the challenge_transition_guard trigger,
 * and tests/db/challenge.test.ts checks that the two agree.
 */
export const TRANSITIONS: Record<ChallengeState, Partial<Record<ChallengeEvent, ChallengeState>>> = {
  AVAILABLE: { generate: "SHORTLIST_GENERATED", stop: "CLOSED", month_end: "ARCHIVED" },
  SHORTLIST_GENERATED: { reroll: "SHORTLIST_GENERATED", select: "ACTIVE", stop: "CLOSED", month_end: "ARCHIVED" },
  ACTIVE: { reroll: "SHORTLIST_GENERATED", complete: "COMPLETED", abandon: "REPLACEMENT_AVAILABLE", stop: "CLOSED", month_end: "UNFINISHED" },
  REPLACEMENT_AVAILABLE: { generate: "SHORTLIST_GENERATED", stop: "CLOSED", month_end: "ARCHIVED" },
  COMPLETED: { month_end: "COMPLETED" },
  CLOSED: { month_end: "CLOSED" },
  UNFINISHED: {},
  ARCHIVED: {},
};

const REFUSAL: Record<ChallengeEvent, string> = {
  generate: "A new shortlist cannot be drawn right now.",
  reroll: "There is nothing to reroll right now.",
  select: "There is no open shortlist to choose from.",
  complete: "There is no active Game of the Month to complete.",
  abandon: "There is no active Game of the Month to abandon.",
  stop: "This month's challenge has already ended.",
  month_end: "This month has already been archived.",
};

export function nextState(state: ChallengeState, event: ChallengeEvent): ChallengeState {
  const next = TRANSITIONS[state][event];
  if (!next) {
    const why = state === "COMPLETED" ? " This month's challenge is complete." : state === "CLOSED" ? " This month's challenge is closed." : "";
    throw new UserError(REFUSAL[event] + why, "invalid_transition");
  }
  return next;
}
