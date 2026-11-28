import { Command, Query } from "@effect/ui"
import {
  Context,
  Effect,
  Layer,
  Option,
  Redacted,
  Schema,
  Stream,
} from "effect"
import type { AppServices } from "@/AppServices"
import { clearAiMemory } from "@/AiChat/runtime"
import { importPaprika } from "@/Recipes/actions"
import {
  aiChatModel,
  aiCountry,
  exportAllData,
  importAllData,
  mealPlanWeekStart,
  openAiApiKey,
  openAiApiUrl,
  openAiModel,
} from "@/Settings"

// The settings Settings shows as text, by name. Each reads and writes the text
// its input holds, through the setting's `schemaInput`.
const textSettings = {
  openAiApiKey,
  openAiApiUrl,
  aiChatModel,
  openAiModel,
  aiCountry,
  mealPlanWeekStart,
} as const

export const SettingName = Schema.Literals([
  "openAiApiKey",
  "openAiApiUrl",
  "aiChatModel",
  "openAiModel",
  "aiCountry",
  "mealPlanWeekStart",
])
export type SettingName = typeof SettingName.Type

/**
 * A setting as the text its input shows: empty when it's cleared and has no
 * initial value. Redacted, since the API key is one of them.
 */
export class SettingText extends Query.StreamService<SettingText>()(
  "settings/SettingText",
  {
    args: { name: SettingName },
    success: Schema.Redacted(Schema.String),
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(Effect.context<AppServices>(), (context) => ({ name }) => {
      const setting = textSettings[
        name
      ] as (typeof textSettings)["openAiApiUrl"]
      const encode = Schema.encodeSync(setting.schemaInput)
      return setting.changes.pipe(
        Stream.map((value) => Redacted.make(encode(value))),
        Stream.orDie,
        Stream.provideContext(context),
      )
    }),
  )
}

/**
 * Saves the text typed into a setting's input. Empty text clears it; text the
 * setting can't decode changes nothing.
 */
export class SaveSettingText extends Command.Service<SaveSettingText>()(
  "settings/SaveSettingText",
  { args: { name: SettingName, text: Schema.Redacted(Schema.String) } },
) {
  static readonly layer = this.toLayer(
    Effect.map(Effect.context<AppServices>(), (context) => ({ name, text }) => {
      const setting = textSettings[
        name
      ] as (typeof textSettings)["openAiApiUrl"]
      return Schema.decodeEffect(setting.schemaInput)(
        Redacted.value(text),
      ).pipe(
        Effect.flatMap((value) => setting.set(value)),
        Effect.tapCause(Effect.logWarning),
        Effect.ignore,
        Effect.provideContext(context),
      )
    }),
  )
}

/** Forgets what the AI chat learned, such as allergies and preferences */
export class ClearAiMemory extends Command.Service<ClearAiMemory>()(
  "settings/ClearAiMemory",
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<AppServices>(),
      (context) => () =>
        clearAiMemory.pipe(
          Effect.tapCause(Effect.logWarning),
          Effect.ignore,
          Effect.provideContext(context),
        ),
    ),
  )
}

/** Shares a file with everything on this device, where files can be shared */
export class ExportAllData extends Command.Service<ExportAllData>()(
  "settings/ExportAllData",
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<AppServices>(),
      (context) => () =>
        exportAllData.pipe(
          Effect.tapCause(Effect.logWarning),
          Effect.ignore,
          Effect.provideContext(context),
        ),
    ),
  )
}

/** Imports recipes from a Paprika export, with a toast for the outcome */
export class ImportPaprika extends Command.Service<ImportPaprika>()(
  "settings/ImportPaprika",
  { args: { file: Schema.instanceOf(File) } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<AppServices>(),
      (context) =>
        ({ file }) =>
          importPaprika(file).pipe(
            Effect.ignore,
            Effect.provideContext(context),
          ),
    ),
  )
}

// Import all data
//
// A `File` can't live in a Model, so the one picked for "Import all data"
// waits here while the user confirms. Each component that provides these
// Commands gets its own.

class HeldImportFile extends Context.Service<
  HeldImportFile,
  { current: Option.Option<File> }
>()("settings/HeldImportFile") {
  static readonly layer = Layer.sync(HeldImportFile, () => ({
    current: Option.none<File>(),
  }))
}

/** Keeps the file picked for "Import all data" until it's confirmed */
export class HoldImportFile extends Command.Service<HoldImportFile>()(
  "settings/HoldImportFile",
  { args: { file: Schema.instanceOf(File) } },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const held = yield* HeldImportFile
      return ({ file }) =>
        Effect.sync(() => {
          held.current = Option.some(file)
        })
    }),
  )
}

/** Imports the held file, with a toast for the outcome */
export class ImportHeldFile extends Command.Service<ImportHeldFile>()(
  "settings/ImportHeldFile",
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const held = yield* HeldImportFile
      const context = yield* Effect.context<AppServices>()
      return () =>
        Effect.suspend(() => {
          const file = held.current
          held.current = Option.none()
          return Option.match(file, {
            onNone: () => Effect.void,
            onSome: (file) => importAllData(file),
          })
        }).pipe(Effect.ignore, Effect.provideContext(context))
    }),
  )
}

/** The Commands of the "Import all data" flow, sharing the held file */
export const importAllLayer = Layer.mergeAll(
  HoldImportFile.layer,
  ImportHeldFile.layer,
).pipe(Layer.provide(HeldImportFile.layer))
