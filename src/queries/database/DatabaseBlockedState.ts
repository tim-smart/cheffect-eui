import { databaseBlocked } from "@/IndexedDb"
import { Query } from "@effect/ui"
import { Schema } from "effect"

/**
 * Whether another tab holds the database open on an older version, which
 * blocks this tab's upgrade until it closes.
 */
export class DatabaseBlockedState extends Query.StreamService<DatabaseBlockedState>()(
  "database/DatabaseBlockedState",
  { success: Schema.Boolean },
) {
  static readonly layer = this.toLayer(() => databaseBlocked.changes)
}
