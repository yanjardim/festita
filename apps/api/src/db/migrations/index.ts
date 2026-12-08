import type { Migration } from "./runner.js";
import { baseline } from "./0001_baseline.js";
import { backfillEventSearchText } from "./0002_backfill_event_search_text.js";
import { accountDeletion } from "./0003_account_deletion.js";
import { trustSafety } from "./0004_trust_safety.js";
import { analytics } from "./0005_analytics.js";

/**
 * Every migration, in apply order. Ids must be strictly ascending.
 *
 * To add one: create `NNNN_short_name.ts` next to this file exporting a `Migration`
 * with the next id, then append it here. Never edit or remove an entry that has
 * shipped. See docs/database.md.
 */
export const MIGRATIONS: readonly Migration[] = [baseline, backfillEventSearchText, accountDeletion, trustSafety, analytics];
