/**
 * A per-device setting in localStorage, encoded as the KeyValueStore's schema
 * stores encode it, so a value an older build wrote still reads.
 *
 * Reads are synchronous, as localStorage is. `changes` emits the current
 * value, then every write, from this tab or another one.
 */
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import type * as Stream from "effect/Stream"
import * as Cell from "@/lib/Cell"

export interface LocalSetting<A> {
  readonly key: string
  readonly get: Effect.Effect<A>
  readonly set: (value: A) => Effect.Effect<void>
  readonly update: (f: (value: A) => A) => Effect.Effect<void>
  readonly changes: Stream.Stream<A>
  /** The value now, for code outside Effect */
  readonly current: () => A
}

const storage = (): Storage | undefined => {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage
  } catch {
    return undefined
  }
}

export const make = <A, I>(options: {
  readonly key: string
  readonly schema: Schema.Codec<A, I>
  readonly defaultValue: () => A
}): LocalSetting<A> => {
  const codec = Schema.fromJsonString(Schema.toCodecJson(options.schema))
  const decode = Schema.decodeUnknownOption(codec)
  const encode = Schema.encodeSync(codec)
  const cell = Cell.make(
    (): A =>
      Option.fromNullishOr(storage()?.getItem(options.key)).pipe(
        Option.flatMap(decode),
        Option.getOrElse(options.defaultValue),
      ),
    (value) => storage()?.setItem(options.key, encode(value)),
  )
  if (typeof window !== "undefined") {
    window.addEventListener("storage", (event) => {
      if (event.key === options.key || event.key === null) cell.notify()
    })
  }
  return {
    key: options.key,
    current: cell.get,
    get: Effect.sync(cell.get),
    set: (value) => Effect.sync(() => cell.set(value)),
    update: (f) => Effect.sync(() => cell.update(f)),
    changes: cell.changes,
  }
}
