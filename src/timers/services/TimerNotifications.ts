import type { Timer, TimerId } from "#domain/Timer"
import * as Effect from "effect/Effect"
import * as FiberHandle from "effect/FiberHandle"
import * as Layer from "effect/Layer"
import * as Ref from "effect/Ref"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import { toast } from "../../toasts/services/toast.ts"
import { dismissTimer, timerUiStatesStream } from "./timers.ts"

declare global {
  interface NotificationOptions {
    showTrigger?: NotificationTrigger
  }

  interface NotificationTrigger {}

  class TimestampTrigger implements NotificationTrigger {
    constructor(timestamp: number)
  }
}

export const TimerNotifications = Layer.effectDiscard(
  Effect.gen(function* () {
    const run = Effect.runForkWith(
      yield* Effect.context<Effect.Services<ReturnType<typeof dismissTimer>>>(),
    )
    const dismiss = (timerId: TimerId) =>
      run(dismissTimer(timerId).pipe(Effect.tapCause(Effect.logWarning)))
    const notifiedRef = yield* Ref.make<Map<string, Timer>>(new Map())

    const notify = (timerId: TimerId, label: string) =>
      Effect.sync(() => {
        let toastId: number | string | undefined
        toastId = toast(`Timer finished: ${label}`, {
          action: {
            label: "Dismiss",
            onClick: () => {
              if (toastId !== undefined) {
                toast.dismiss(toastId)
              }
              dismiss(timerId)
            },
          },
          onDismiss: () => {
            dismiss(timerId)
          },
        })
      })

    const vibrateHandle = yield* FiberHandle.make()
    const vibrate = Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          if (typeof window === "undefined") return
          const audio = new Audio("/timer.mp3")
          audio.loop = true
          audio.play().catch(() => {
            // ignore
          })
          return audio
        }),
        (audio) =>
          Effect.sync(() => {
            if (!audio) return
            audio.pause()
            audio.currentTime = 0
          }),
      )

      while (true) {
        if (typeof navigator !== "undefined" && "vibrate" in navigator) {
          navigator.vibrate(200)
        }
        yield* Effect.sleep(1000)
      }
    }).pipe(
      Effect.scoped,
      FiberHandle.run(vibrateHandle, { onlyIfMissing: true }),
    )

    // Only a successful read says which timers exist. A failed one keeps the
    // last state, so it can't silence a ringing timer.
    yield* timerUiStatesStream.pipe(
      Stream.tapCause(Effect.logWarning),
      Stream.retry(Schedule.spaced("5 seconds")),
      Stream.runForEach(
        Effect.fnUntraced(function* (timerStates) {
          const notified = yield* Ref.get(notifiedRef)
          const nextNotified = new Map(notified)
          const activeIds = new Set(
            timerStates.map((timerState) => timerState.timer.idString),
          )
          const anyCompleted = timerStates.some(
            (timerState) => timerState.status._tag === "Completed",
          )

          if (anyCompleted) {
            yield* vibrate
          } else {
            yield* FiberHandle.clear(vibrateHandle)
          }

          for (const timer of nextNotified.values()) {
            if (activeIds.has(timer.idString)) continue
            nextNotified.delete(timer.idString)
          }

          for (const timerState of timerStates) {
            const timer = timerState.timer
            if (timerState.status._tag === "Completed") {
              if (!nextNotified.has(timer.idString)) {
                nextNotified.set(timer.idString, timer)
                yield* notify(timer.id, timer.label)
              }
              continue
            }
            nextNotified.delete(timer.idString)
          }

          yield* Ref.set(notifiedRef, nextNotified)
        }),
      ),
      Effect.forkScoped,
    )
  }),
)
