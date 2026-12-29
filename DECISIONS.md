# Decisions

Short records of choices that would be costly or puzzling to reverse. Newest last.

**1. Next.js, PostgreSQL and one image.** One language for pages, rules and background work. Server rendering keeps pages fast on a phone. PostgreSQL gives real constraints, full-text search and partial unique indexes, which the challenge depends on. SQLite would have been simpler to run, but two processes write at once.

**2. The queue is a table.** One user's workload does not justify Redis. The queue is backed up, inspected and locked with tools that are already there.

**3. The rules are in the database too.** State changes, one active game and coin arithmetic are guarded by triggers and constraints. A mistake in the code then produces an error rather than a corrupted history that is noticed a year later.

**4. Months are local calendar months.** The specification asks for the first of the month in the user's timezone. A month is stored as a date and its limits are calculated. If someone moves west and the old month returns, the newer month stays open.

**5. The free reroll replaces the shortlist.** It can be used on the open shortlist, or on the chosen game within 24 hours and under 30 minutes of play. A rerolled game goes back in the pool. For games without automatic playtime, the user confirms that they have barely started.

**6. Zero is not unknown.** A source that says nothing about playtime leaves the history unknown, and unknown games are not drawn unless the user allows it. This is why the review queue exists.

**7. Epic and GOG are imported, not connected.** Neither offers an interface for a player's library. The alternatives borrow the launcher's identity, need its session, and can break or endanger an account.

**8. No HowLongToBeat.** It would mean copying pages without permission. IGDB has lengths.

**9. Certain matches are joined, the rest are suggested.** A wrong automatic merge mixes two histories. An unmerged pair costs one click.

**10. The journal is stored as a document, not HTML.** Nothing needs sanitising on the way out, pictures are references that can be checked, and the format can be converted later.

**11. Screenshots are never changed.** Originals keep their bytes, their metadata and their folder on the PC. Previews are separate and can be thrown away. A picture used in the journal cannot be deleted.

**12. Backups leave out the encryption key.** A copied backup then does not reveal service credentials. The price is one more file to keep, which BACKUP.md and the settings page say plainly.

**13. Backups with `pg_dump`, not JSON.** It is exact and transactional. The JSON export is for reading and for leaving.

**14. The companion is a Go program with a page on localhost.** One file of about 10 MB, no installer, no administrator and no runtime. A window toolkit would have multiplied its size. The page listens on this PC only and needs a key that only the tray icon knows.

**15. One account.** The specification describes one person. Every row has an owner, so more accounts could be added, but there are no roles, invitations or sharing to keep safe today.

**16. Overall ratings are chosen, not averaged.** A game can be more or less than its parts.

**17. Awards are never decided by the software.** It lists what was played and rated that year, and the user chooses.

**18. No editing offline.** Drafts survive a lost connection, and everything else shows that the server is away. Full offline use would need two-way synchronisation of the rules, which would weaken "the server decides".

**19. The app needs an address of its own.** Hosting under a path such as `/games` is not supported.
