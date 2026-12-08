import { sql } from "drizzle-orm";
import { buildEventSearchText, type EventCategory } from "@festita/shared";
import type { Migration } from "./runner.js";

/**
 * One-off backfill of `events.search_text` for rows written before the column was
 * populated. This used to run on every boot inside `ensureSchema`; every write path
 * now sets `search_text`, so running it once is enough.
 *
 * Uses raw SQL against fixed columns (not schema.ts) so later schema changes can't
 * break it.
 */
export const backfillEventSearchText: Migration = {
  id: 2,
  name: "backfill_event_search_text",
  up: async (query) => {
    const rows = await query<{
      id: string;
      title: string;
      venue_name: string;
      neighborhood: string;
      description: string;
      category: string;
      host_display_name: string | null;
      host_handle: string | null;
    }>(sql`
      SELECT e.id, e.title, e.venue_name, e.neighborhood, e.description, e.category,
             u.display_name AS host_display_name, u.handle AS host_handle
      FROM events e
      LEFT JOIN users u ON u.id = e.host_id
      WHERE e.search_text = ''
    `);

    for (const row of rows) {
      const searchText = buildEventSearchText({
        title: row.title,
        venueName: row.venue_name,
        neighborhood: row.neighborhood,
        description: row.description,
        category: row.category as EventCategory,
        hostDisplayName: row.host_display_name,
        hostHandle: row.host_handle,
      });
      if (searchText) {
        await query(sql`UPDATE events SET search_text = ${searchText} WHERE id = ${row.id}`);
      }
    }
  },
};
