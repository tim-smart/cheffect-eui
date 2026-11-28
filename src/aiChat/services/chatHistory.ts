import { Effect, Queue, Stream } from "effect"

// -----------------------------------------------------------------------------
// The chat's history entry
// -----------------------------------------------------------------------------
//
// Opening the chat pushes a copy of the page's history entry, as the
// reference app does, so Back closes the chat and stays on the page. The
// copy keeps the Router's state, so the Router sees the page it was on and
// does nothing when Back leaves it.

const marker = "cheffect/aiChat"

let pushed = false
// history.back() lands later, so a reopen waits for it before pushing
let steppingBack = false
let pushAfterStep = false

const onChatEntry = () =>
  typeof history.state === "object" &&
  history.state !== null &&
  marker in history.state

const push = () => {
  pushed = true
  history.pushState(
    { ...(history.state ?? {}), [marker]: true },
    "",
    location.href,
  )
}

/** Pushes the chat's entry, unless it's there already */
export const pushChatEntry = Effect.sync(() => {
  if (steppingBack) {
    pushAfterStep = true
    return
  }
  if (pushed && onChatEntry()) return
  push()
})

/**
 * The chat closed some other way: steps back over its entry while the page
 * is still on it. Following a link leaves it, so the new page stays.
 */
export const leaveChatEntry = (options: { readonly back: boolean }) =>
  Effect.sync(() => {
    pushAfterStep = false
    if (steppingBack) return
    const wasPushed = pushed
    pushed = false
    if (wasPushed && options.back && onChatEntry()) {
      steppingBack = true
      history.back()
    }
  })

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    if (!steppingBack) return
    steppingBack = false
    if (pushAfterStep) {
      pushAfterStep = false
      push()
    }
  })
}

/** Back, or Forward, left the chat's entry */
export const chatEntryPopped: Stream.Stream<void> = Stream.callback<void>(
  (queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listener = () => {
          if (steppingBack || !pushed || onChatEntry()) return
          pushed = false
          Queue.offerUnsafe(queue, undefined)
        }
        window.addEventListener("popstate", listener)
        return listener
      }),
      (listener) =>
        Effect.sync(() => window.removeEventListener("popstate", listener)),
    ),
)
