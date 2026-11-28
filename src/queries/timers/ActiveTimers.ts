import { Timer } from "#domain/Timer"
import { Query } from "@effect/ui"
import { Duration, Effect, Schema, Stream } from "effect"
import { timerUiStatesStream } from "../../timers/services/timers.ts"

export const TimerState = Schema.Struct({
  timer: Timer,
  status: Schema.Literals(["Running", "Paused", "Completed"]),
  /** What's left, in milliseconds; 0 once it has gone off */
  remainingMs: Schema.Finite,
  /** How much of the timer has run, from 0 to 1 */
  progress: Schema.Finite,
})
export type TimerState = typeof TimerState.Type
/** The active timers, oldest first, four times a second */
export class ActiveTimers extends Query.StreamService<ActiveTimers>()(
  "timers/ActiveTimers",
  { success: Schema.Array(TimerState) },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<Stream.Services<typeof timerUiStatesStream>>(),
      (context) => () =>
        timerUiStatesStream.pipe(
          Stream.map((states) =>
            states.map(({ timer, status, progress }) => ({
              timer,
              status: status._tag,
              remainingMs:
                status._tag === "Completed"
                  ? 0
                  : Duration.toMillis(status.remaining),
              progress,
            })),
          ),
          Stream.orDie,
          Stream.provideContext(context),
        ),
    ),
  )
}
