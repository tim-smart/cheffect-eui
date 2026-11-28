/**
 * A value that code outside Effect can read and write, such as the toasts a
 * callback posts, with a Stream of its changes for a `Query.StreamService`.
 * Components never hold one: they read it through a query.
 */
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"

export interface Cell<A> {
  readonly get: () => A
  readonly set: (value: A) => void
  readonly update: (f: (value: A) => A) => void
  /** The current value, then every change */
  readonly changes: Stream.Stream<A>
  /** Calls `listener` on every change; returns the function that stops it */
  readonly subscribe: (listener: (value: A) => void) => () => void
}

export const make = <A>(
  read: () => A,
  write?: (value: A) => void,
): Cell<A> & { readonly notify: () => void } => {
  let value = read()
  const listeners = new Set<(value: A) => void>()
  const notify = () => {
    value = read()
    for (const listener of listeners) listener(value)
  }
  const set = (next: A) => {
    if (write) {
      write(next)
      notify()
    } else {
      value = next
      for (const listener of listeners) listener(value)
    }
  }
  const get = () => (write ? read() : value)
  const subscribe = (listener: (value: A) => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  return {
    get,
    set,
    update: (f) => set(f(get())),
    notify,
    subscribe,
    changes: Stream.callback<A>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          Queue.offerUnsafe(queue, get())
          return subscribe((next) => Queue.offerUnsafe(queue, next))
        }),
        (unsubscribe) => Effect.sync(unsubscribe),
      ),
    ),
  }
}

/** A cell that holds its value in memory */
export const of = <A>(initial: A): Cell<A> => {
  let value = initial
  return make(
    () => value,
    (next) => {
      value = next
    },
  )
}
