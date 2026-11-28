import type * as IndexedDb from "@effect/platform-browser/IndexedDb"
import type { IndexedDbQueryError } from "@effect/platform-browser/IndexedDbQueryBuilder"
import * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Function from "effect/Function"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as SchemaTransformation from "effect/SchemaTransformation"
import * as Stream from "effect/Stream"
import type * as EventJournal from "effect/eventlog/EventJournal"
import type * as EventLog from "effect/eventlog/EventLog"
import { writeEvent } from "../../database/services/EventLog.ts"
import {
  exportAll,
  ExportFileJson,
  importAll,
} from "../../database/services/ExportFile.ts"
import type { QueryBuilder } from "../../database/services/IndexedDb.ts"
import * as LocalSetting from "../../lib/LocalSetting.ts"
import { toast } from "../../toasts/services/toast.ts"
import { withToast } from "../../toasts/services/withToast.ts"
import { SettingEvent } from "./Events.ts"
import { SettingsRepo, type SettingValues } from "./Repo.ts"

// A setting's value is its encoded `Option` as a JSON string. A cleared
// setting, or one that no longer decodes, reads as `None` and falls back to
// the initial value. A `cached` setting also keeps its last value in
// localStorage, so a page that needs it at once doesn't wait for the store.
export class Setting<S extends Schema.Codec<any, any>> extends Data.Class<{
  name: string
  label: string
  schema: S
  schemaInput: Schema.Codec<Option.Option<S["Type"]>, string>
  initialValue?: S["Type"] | undefined
  cached?: boolean | undefined
}> {
  private readonly valueSchema = Schema.fromJsonString(
    Schema.toCodecJson(
      Schema.Option(this.schema as Schema.Codec<S["Type"], S["Encoded"]>),
    ),
  )

  private readonly cache = this.cached
    ? LocalSetting.make({
        key: `setting:${this.name}`,
        schema: Schema.Option(
          this.schema as Schema.Codec<S["Type"], S["Encoded"]>,
        ),
        defaultValue: Option.none,
      })
    : undefined

  private readonly decode = (values: SettingValues): Option.Option<S["Type"]> =>
    Option.fromUndefinedOr(values.get(this.name)).pipe(
      Option.flatMap(Schema.decodeUnknownOption(this.valueSchema)),
      Option.flatten,
      this.initialValue !== undefined
        ? Option.orElse(() => Option.some(this.initialValue!))
        : Function.identity,
    )

  /** The value, then every change */
  get changes(): Stream.Stream<
    Option.Option<S["Type"]>,
    IndexedDbQueryError,
    SettingsRepo
  > {
    const cache = this.cache
    const live = SettingsRepo.useSync((_) => _.stream).pipe(
      Stream.unwrap,
      Stream.map(this.decode),
      Stream.changes,
    )
    if (cache === undefined) return live
    const cached = cache.current()
    return Stream.concat(
      Option.isSome(cached) ? Stream.make(cached) : Stream.empty,
      live.pipe(Stream.tap((value) => cache.set(value))),
    ).pipe(Stream.changes)
  }

  /** The current value */
  get get(): Effect.Effect<
    Option.Option<S["Type"]>,
    IndexedDbQueryError,
    SettingsRepo
  > {
    return Stream.runHead(this.changes).pipe(Effect.map(Option.flatten))
  }

  /** Writes a new value; `None` clears it */
  set(
    value: Option.Option<S["Type"]>,
  ): Effect.Effect<
    void,
    EventJournal.EventJournalError | IndexedDbQueryError,
    EventLog.EventLog | QueryBuilder | IndexedDb.IndexedDb
  > {
    return writeEvent(
      SettingEvent.set({
        id: this.name,
        value: Schema.encodeSync(this.valueSchema)(value),
      }),
    ).pipe(Effect.andThen(this.cache ? this.cache.set(value) : Effect.void))
  }
}

const OptionFromString = Schema.String.pipe(
  Schema.decodeTo(
    Schema.Option(Schema.String),
    SchemaTransformation.transform({
      decode: (s) => (s === "" ? Option.none() : Option.some(s)),
      encode: Option.match({
        onNone: () => "",
        onSome: (s) => s,
      }),
    }),
  ),
)

const AsSome = <S extends Schema.Codec<any, any>>(
  schema: S,
  orElse: () => S["Type"],
) =>
  schema.pipe(
    Schema.decodeTo(
      Schema.Option(Schema.toType(schema)),
      SchemaTransformation.transform({
        decode: (a: S["Type"]) => Option.some(a),
        encode: Option.getOrElse(orElse),
      }),
    ),
  )

export const openAiApiKey = new Setting({
  name: "openAiApiKey",
  label: "OpenAI API key",
  schema: Schema.RedactedFromValue(Schema.String),
  schemaInput: OptionFromString.pipe(
    Schema.decodeTo(Schema.Option(Schema.RedactedFromValue(Schema.String))),
  ),
})

// Any OpenAI-compatible API can stand in for OpenAI.
export const openAiApiUrl = new Setting({
  name: "openAiApiUrl",
  label: "OpenAI API URL",
  schema: Schema.NonEmptyString,
  schemaInput: OptionFromString,
  initialValue: "https://api.openai.com/v1",
})

export const aiChatModel = new Setting({
  name: "aiChatModel",
  label: "AI chat model",
  schema: Schema.NonEmptyString,
  schemaInput: OptionFromString,
  initialValue: "gpt-6-sol",
})

export const openAiModel = new Setting({
  name: "openAiModel",
  label: "Extraction model",
  schema: Schema.NonEmptyString,
  schemaInput: OptionFromString,
  initialValue: "gpt-6-luna",
})

export const aiCountry = new Setting({
  name: "aiCountry",
  label: "Country",
  schema: Schema.NonEmptyString,
  schemaInput: OptionFromString,
})

const WeekDays = Schema.Literals([0, 1, 2, 3, 4, 5, 6])

export const mealPlanWeekStart = new Setting({
  name: "mealPlanWeekStart",
  label: "Week start",
  schema: WeekDays,
  schemaInput: AsSome(
    Schema.FiniteFromString.pipe(Schema.decodeTo(WeekDays)),
    () => 0 as const,
  ),
  cached: true,
})

// Export and import
//
// Both run on the EventLog, so export works offline, with sync off and before
// the remote has ever connected. Export keeps the share-only behaviour: where
// files can't be shared it does nothing.

export const exportAllData = Effect.gen(function* () {
  const json = yield* exportAll.pipe(
    Effect.flatMap(Schema.encodeEffect(ExportFileJson)),
  )
  const file = new File([json], `cheffect-${new Date().toISOString()}.txt`, {
    type: "text/plain",
  })
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file] })
  }
})

// A file that doesn't decode writes nothing. One that fails part way can be
// imported again, because import merges.
export const importAllData = Effect.fnUntraced(
  function* (file: File) {
    const text = yield* Effect.promise(() => file.text())
    yield* importAll(text)
  },
  withToast(() => ({
    loading: "Importing data",
    onExit(exit, toastId) {
      if (Exit.isSuccess(exit)) {
        return toast.success("Data imported", {
          id: toastId,
          cancel: undefined,
        })
      }
      const error = Cause.squash(exit.cause)
      if (Schema.isSchemaError(error)) {
        return toast.error("This file can't be imported. Nothing changed.", {
          id: toastId,
          cancel: undefined,
          description: error.message,
        })
      }
      toast.error("Import didn't finish. Import the file again.", {
        id: toastId,
        cancel: undefined,
      })
    },
  })),
)

/**
 * The settings Settings shows as text, by name. Each reads and writes the
 * text its input holds, through the setting's `schemaInput`.
 */
export const textSettings = {
  openAiApiKey,
  openAiApiUrl,
  aiChatModel,
  openAiModel,
  aiCountry,
  mealPlanWeekStart,
} as const
