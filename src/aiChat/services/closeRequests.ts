import { Effect, Queue, Stream } from "effect"

// -----------------------------------------------------------------------------
// Closing from elsewhere
// -----------------------------------------------------------------------------

const closeListeners = new Set<() => void>()
/** Every request from elsewhere in the app to close the chat */
export const closeRequests: Stream.Stream<void> = Stream.callback<void>(
  (queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listener = () => Queue.offerUnsafe(queue, undefined)
        closeListeners.add(listener)
        return listener
      }),
      (listener) => Effect.sync(() => closeListeners.delete(listener)),
    ),
)
