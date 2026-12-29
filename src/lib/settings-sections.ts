export const SECTIONS = {
  integrations: ["Libraries", "Steam, Epic Games, GOG, RomM and game details"],
  challenge: ["Monthly draw", "What can be drawn, rerolls and coins"],
  screenshots: ["Screenshots", "Your PC companion and watched folders"],
  notifications: ["Notifications", "What you hear about, and where"],
  appearance: ["Appearance", "Accent colour, covers and motion"],
  backup: ["Backup and storage", "Backups, export and disk space"],
  profile: ["Profile and security", "Your name, timezone, password and devices"],
} as const;
export type SectionKey = keyof typeof SECTIONS;
