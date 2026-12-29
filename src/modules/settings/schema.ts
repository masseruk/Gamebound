import { z } from "zod";

const hour = z.number().int().min(0).max(23);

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
export type NotificationType = keyof typeof NOTIFICATION_TYPES;

const channelFlags = z.object({ app: z.boolean(), push: z.boolean(), ntfy: z.boolean(), email: z.boolean() });
export type Channel = keyof z.infer<typeof channelFlags>;
const allOn = { app: true, push: true, ntfy: true, email: false };
const appOnly = { app: true, push: false, ntfy: false, email: false };
const off = { app: false, push: false, ntfy: false, email: false };

export const settingsSchema = z.object({
  appearance: z.object({
    dynamicAccent: z.boolean().default(true),
    accent: z.string().regex(/^#[0-9a-f]{6}$/i).default("#7fbfae"),
    reveal: z.boolean().default(true),
    coverSize: z.enum(["s", "m", "l"]).default("m"),
    libraryView: z.enum(["grid", "list"]).default("grid"),
  }).prefault({}),
  economy: z.object({
    startingBalance: z.number().int().min(0).max(100).default(2),
    maxBalance: z.number().int().min(1).max(100).default(5),
    completionReward: z.number().int().min(0).max(100).default(1),
    abandonCost: z.number().int().min(0).max(100).default(2),
  }).prefault({}),
  reroll: z.object({
    windowHours: z.number().int().min(1).max(744).default(24),
    maxMinutes: z.number().int().min(1).max(6000).default(30),
  }).prefault({}),
  selection: z.object({
    shortlistSize: z.number().int().min(2).max(10).default(5),
    includeUnknownHistory: z.boolean().default(false),
    includeUnknownLength: z.boolean().default(true),
    birthYear: z.number().int().min(1900).max(2100).nullable().default(null),
  }).prefault({}),
  sync: z.object({
    ownershipHours: z.number().int().min(1).max(168).default(24),
    progressMinutes: z.number().int().min(15).max(1440).default(60),
  }).prefault({}),
  notifications: z.object({
    hour: hour.default(9),
    deadlineDays: z.number().int().min(1).max(14).default(5),
    types: z.object({
      selection_available: channelFlags.default(allOn),
      deadline: channelFlags.default(allOn),
      challenge_completed: channelFlags.default(appOnly),
      coins_earned: channelFlags.default(appOnly),
      screenshots_waiting: channelFlags.default(appOnly),
      memories: channelFlags.default(off),
      sync_failed: channelFlags.default(appOnly),
      retrospective: channelFlags.default(allOn),
    }).prefault({}),
  }).prefault({}),
  backup: z.object({
    enabled: z.boolean().default(true),
    hour: hour.default(3),
    everyDays: z.number().int().min(1).max(30).default(1),
    keep: z.number().int().min(1).max(365).default(14),
    includeMedia: z.boolean().default(true),
  }).prefault({}),
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaultSettings = (): Settings => settingsSchema.parse({});
