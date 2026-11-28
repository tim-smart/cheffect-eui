import { Query } from "@effect/ui"
import { Effect, Option, Schema, Stream } from "effect"

/** Keeps the screen awake while subscribed, as while a recipe page is open.
 * Emits whether the browser granted the lock. */
export class ScreenWakeLock extends Query.StreamService<ScreenWakeLock>()(
  "recipes/ScreenWakeLock",
  { success: Schema.Boolean },
) {
  static readonly layer = this.toLayer(() =>
    Stream.scoped(
      Stream.fromEffect(
        Effect.acquireRelease(
          Effect.tryPromise(() => navigator.wakeLock.request("screen")).pipe(
            Effect.option,
          ),
          (lock) =>
            Option.match(lock, {
              onNone: () => Effect.void,
              onSome: (lock) => Effect.promise(() => lock.release()),
            }),
        ),
      ).pipe(Stream.map(Option.isSome), Stream.concat(Stream.never)),
    ),
  )
}
