import type { Migration } from "./runner.js";

/** Tombstone column for deleted (anonymized) accounts. */
export const accountDeletion: Migration = {
  id: 3,
  name: "account_deletion",
  up: [`ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`],
};
