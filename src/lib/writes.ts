/**
 * Helpers for the Commands that write: the services are captured when the
 * Layer is built, and a write that fails is logged, as the reference app did.
 * The page shows what was written.
 */
import * as Effect from "effect/Effect"

/** A Command's handler that runs `body` on the captured services */
export const writer = <Args, R>(
  body: (args: Args) => Effect.Effect<void, unknown, R>,
) =>
  Effect.map(
    Effect.context<R>(),
    (context) => (args: Args) =>
      body(args).pipe(
        Effect.catchCause(Effect.logWarning),
        Effect.provideContext(context),
      ),
  )

/** Asks before a destructive write */
export const confirm = (message: string) =>
  Effect.sync(() => typeof window !== "undefined" && window.confirm(message))
