import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as EventJournal from "effect/eventlog/EventJournal"
import { SyncRemote } from "../../database/services/EventLog.ts"
import { join } from "./Join.ts"
import { takeJoinLink } from "./ShareLink.ts"

// The share link this page was opened with, taken out of the address bar
// before the router starts (see main.ts).
export const initialJoinLink = takeJoinLink()

// Joins and reloads into the joined collection. Other tabs reload when the
// database is rebuilt.
export const joinCollection = (target: {
  readonly identity: string
  readonly serverUrl?: string | undefined
}) =>
  join(target).pipe(
    Effect.tapCause(Effect.logWarning),
    // Even a failed wipe may have closed the journal or changed identity.
    // Never resume the old services; reload while their writers remain locked.
    Effect.exit,
    Effect.andThen(Effect.sync(() => window.location.reload())),
    Effect.andThen(Effect.never),
    Effect.scoped,
  )

// Whether the join dialog should offer an export first: unless sync is on,
// connected, and has nothing left to upload, the device may hold the only
// copy of something.
export const exportAdvised = Effect.gen(function* () {
  const journal = yield* EventJournal.EventJournal
  const remote = yield* SyncRemote.use((_) => _.current)
  if (Option.isSome(remote)) {
    const pending = yield* journal.withRemoteUncommited(
      remote.value.id,
      () => Effect.void,
    )
    return Option.isSome(pending)
  }
  return (yield* journal.entries).length > 0
})
