import type { Timer, TimerId } from "#domain/Timer"
import * as Data from "effect/Data"
import * as DateTime from "effect/DateTime"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import { writeEvent } from "../../database/services/EventLog.ts"
import { TimerEvent, timerRunningState } from "./Events.ts"
import { TimerRepo } from "./Repo.ts"

/** The active timers, then every change */
export const activeTimersStream = TimerRepo.useSync((_) => _.stream).pipe(
  Stream.unwrap,
)

export type TimerStatus = Data.TaggedEnum<{
  Running: {
    remaining: Duration.Duration
  }
  Paused: {
    remaining: Duration.Duration
  }
  Completed: {}
}>
export const TimerStatus = Data.taggedEnum<TimerStatus>()

export interface TimerUiState {
  timer: Timer
  status: TimerStatus
  progress: number
}

export const timerUiState = (
  timers: ReadonlyArray<Timer>,
  now: DateTime.Utc,
): ReadonlyArray<TimerUiState> =>
  timers.map((timer) => {
    const remaining = timer.remainingAt(now)
    const remainingMs = Duration.toMillis(remaining)
    const totalMs = Math.max(1, Duration.toMillis(timer.duration))
    const progress =
      remainingMs === 0
        ? 1
        : Math.min(1, Math.max(0, 1 - remainingMs / totalMs))
    const status =
      remainingMs <= 0
        ? TimerStatus.Completed()
        : timer.pausedRemaining !== null
          ? TimerStatus.Paused({ remaining })
          : TimerStatus.Running({ remaining })
    return { timer, status, progress }
  })

const ticks = Stream.fromSchedule(Schedule.spaced("250 millis")).pipe(
  Stream.concat(Stream.never),
  Stream.prepend([0]),
)

/** Every active timer's status, four times a second */
export const timerUiStatesStream = activeTimersStream.pipe(
  Stream.zipLatest(ticks),
  Stream.mapEffect(([timers]) =>
    Effect.map(DateTime.now, (now) => timerUiState(timers, now)),
  ),
)

export const dismissTimer = (id: TimerId) =>
  writeEvent(TimerEvent.remove({ id }))

export const toggleTimer = (timer: Timer) =>
  writeEvent(
    timerRunningState(timer.pausedRemaining ? timer.resume() : timer.pause()),
  )

export const addTimerDuration = Effect.fnUntraced(function* (
  timer: Timer,
  duration: Duration.Duration,
) {
  const now = yield* DateTime.now
  yield* writeEvent(timerRunningState(timer.add(now, duration)))
})
