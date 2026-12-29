/** Human wording for stored values. No imports, so it is safe in browser code. */
export const STOREFRONT_KEYS = ["steam", "epic", "gog", "romm", "manual"] as const;
export const STOREFRONT_LABEL: Record<string, string> = { steam: "Steam", epic: "Epic Games", gog: "GOG", romm: "RomM", manual: "Added by hand" };
export const STATUS_KEYS = ["unplayed", "playing", "paused", "completed", "fully_completed", "abandoned", "replaying", "unknown"] as const;
export const STATUS_LABEL: Record<string, string> = {
  unplayed: "Unplayed", playing: "Playing", paused: "Paused", completed: "Completed", fully_completed: "Fully completed",
  abandoned: "Abandoned", replaying: "Replaying", unknown: "Unknown",
};
export const KIND_LABEL: Record<string, string> = {
  game: "Game", dlc: "DLC", demo: "Demo", soundtrack: "Soundtrack", application: "Application", server: "Dedicated server", test: "Test client", other: "Other",
};
export const HISTORY_LABEL: Record<string, string> = { unplayed: "Never played", played: "Played", unknown: "Not known" };
export const COMPLETION_LABEL: Record<string, string> = {
  main: "Main story", main_extra: "Main story and extras", full: "Fully completed", personal_goal: "Personal goal", other: "Other",
};
export const RATING_CATEGORIES = {
  gameplay: "Gameplay", story: "Story", art: "Graphics and art direction", soundtrack: "Soundtrack", sound: "Sound design", atmosphere: "Atmosphere", replayability: "Replayability",
} as const;
export const ABANDON_REASONS = {
  not_enjoying: "Not enjoying the game", technical: "Technical issues", accessibility: "Accessibility problems", difficult: "Too difficult",
  time: "Too time-consuming", interest: "No longer interested", other: "Other",
} as const;
export const LENGTH_PRESETS = [
  { label: "Under 5 h", min: null, max: 300 }, { label: "5–10 h", min: 300, max: 600 }, { label: "10–20 h", min: 600, max: 1200 },
  { label: "20–40 h", min: 1200, max: 2400 }, { label: "40–60 h", min: 2400, max: 3600 }, { label: "Over 60 h", min: 3600, max: null },
] as const;
export type MonthOutcome = "completed" | "unfinished" | "abandoned" | "skipped" | "current" | "future";
export const OUTCOME_LABEL: Record<MonthOutcome, string> = {
  completed: "Completed", unfinished: "Unfinished", abandoned: "Abandoned", skipped: "Skipped", current: "This month", future: "To come",
};
export const NOTIFICATION_TYPES = {
  selection_available: "A new monthly selection is available",
  deadline: "The monthly challenge is close to its deadline",
  challenge_completed: "Monthly challenge completed",
  coins_earned: "Coins earned",
  screenshots_waiting: "Screenshots are waiting in the inbox",
  memories: "Memories from this day in earlier years",
  sync_failed: "A library sync failed",
  retrospective: "Your year in review is ready",
} as const;
