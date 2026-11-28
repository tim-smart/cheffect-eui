import { Query } from "@effect/ui"
import { Effect, Redacted, Schema, Stream } from "effect"
import type { AppServices } from "../../AppServices.ts"
import { textSettings } from "../../settings/services/Settings.ts"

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
