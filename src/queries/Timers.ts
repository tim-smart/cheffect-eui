import { Command, Query } from "@effect/ui"
import { Context, DateTime, Duration, Effect, Schema, Stream } from "effect"
import { Timer, TimerId, TimerIdFromString } from "@/domain/Timer"
import { writeEvent } from "@/EventLog"
import { generateUuidBytes } from "@/lib/Id"
import { TimerEvent } from "@/Timers/Events"
import {
  addTimerDuration,
  dismissTimer,
  timerUiStatesStream,
  toggleTimer,
} from "@/Timers/timers"

type WriteServices = Effect.Services<ReturnType<typeof writeEvent>>

const decodeTimerId = Schema.decodeSync(TimerIdFromString)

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

const run =
  <R>(context: Context.Context<R>) =>
  <E>(effect: Effect.Effect<unknown, E, R>) =>
    effect.pipe(
      Effect.provideContext(context),
      Effect.asVoid,
      Effect.catchCause(Effect.logWarning),
    )

/** Starts a timer for `durationMs` from now */
export class StartTimer extends Command.Service<StartTimer>()(
  "timers/StartTimer",
  { args: { label: Schema.String, durationMs: Schema.Finite } },
) {
  static readonly layer = this.toLayer(
    Effect.map(Effect.context<WriteServices>(), (context) =>
      Effect.fnUntraced(function* ({ label, durationMs }) {
        const now = yield* DateTime.now
        const duration = Duration.millis(durationMs)
        yield* run(context)(
          writeEvent(
            TimerEvent.set(
              Timer.insert.make({
                id: TimerId.make(generateUuidBytes()),
                label,
                duration,
                expiresAt: DateTime.addDuration(now, duration),
                pausedRemaining: null,
                createdAt: now,
                updatedAt: now,
              }),
            ),
          ),
        )
      }),
    ),
  )
}

export class DismissTimer extends Command.Service<DismissTimer>()(
  "timers/DismissTimer",
  { args: { id: Schema.String } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<WriteServices>(),
      (context) =>
        ({ id }) =>
          run(context)(dismissTimer(decodeTimerId(id))),
    ),
  )
}

/** Pauses a running timer, or resumes a paused one */
export class ToggleTimer extends Command.Service<ToggleTimer>()(
  "timers/ToggleTimer",
  { args: { timer: Timer } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<WriteServices>(),
      (context) =>
        ({ timer }) =>
          run(context)(toggleTimer(timer)),
    ),
  )
}

export class AddTimerDuration extends Command.Service<AddTimerDuration>()(
  "timers/AddTimerDuration",
  { args: { timer: Timer, minutes: Schema.Finite } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<WriteServices>(),
      (context) =>
        ({ timer, minutes }) =>
          run(context)(addTimerDuration(timer, Duration.minutes(minutes))),
    ),
  )
}
