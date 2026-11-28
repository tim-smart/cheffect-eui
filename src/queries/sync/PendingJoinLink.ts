import { Query } from "@effect/ui"
import { Option, Schema, Stream } from "effect"
import { identitySetting } from "../../database/services/EventLog.ts"
import { JoinTarget, joinTargetOf } from "../../sync/services/joinTarget.ts"
import { initialJoinLink } from "../../sync/services/sync.ts"

/**
 * The collection the share link this page was opened with points at, unless
 * it's the one this device is already in.
 */
export class PendingJoinLink extends Query.StreamService<PendingJoinLink>()(
  "sync/PendingJoinLink",
  { success: Schema.NullOr(JoinTarget) },
) {
  static readonly layer = this.toLayer(() =>
    identitySetting.changes.pipe(
      Stream.map((identity) =>
        Option.match(initialJoinLink, {
          onNone: () => null,
          onSome: (request) =>
            request.identity === identity ? null : joinTargetOf(request),
        }),
      ),
    ),
  )
}
