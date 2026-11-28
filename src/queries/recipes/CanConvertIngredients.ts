import { Query } from "@effect/ui"
import { Effect, Option, Schema, Stream } from "effect"
import { isAiEnabledChanges } from "../../ai/services/AiHelpers.ts"
import { aiCountry } from "../../settings/services/Settings.ts"

const withContext = <R>() => Effect.context<R>()
/** Whether the ingredients can be converted: the AI is set up and a country
 * is chosen in Settings */
export class CanConvertIngredients extends Query.StreamService<CanConvertIngredients>()(
  "recipes/CanConvertIngredients",
  { success: Schema.Boolean },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<
        | Stream.Services<typeof isAiEnabledChanges>
        | Stream.Services<typeof aiCountry.changes>
      >(),
      (context) => () =>
        isAiEnabledChanges.pipe(
          Stream.zipLatest(aiCountry.changes),
          Stream.map(([enabled, country]) => enabled && Option.isSome(country)),
          Stream.changes,
          Stream.orDie,
          Stream.provideContext(context),
        ),
    ),
  )
}
