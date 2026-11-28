import { Query } from "@effect/ui"
import { Effect, Schema, Stream } from "effect"
import { autocomplete } from "../../groceries/services/Repo.ts"
import {
  aislesStream,
  aliasesStream,
} from "../../groceries/services/groceries.ts"
import { GroceryServices } from "../../groceries/services/write.ts"

/** Names learned from earlier items that contain `query`, for the add field */
export class GroceryNameSuggestions extends Query.StreamService<GroceryNameSuggestions>()(
  "groceries/GroceryNameSuggestions",
  {
    args: { query: Schema.String },
    success: Schema.Array(Schema.String),
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<GroceryServices>(),
      (context) =>
        ({ query }) =>
          aislesStream.pipe(
            Stream.zipLatest(aliasesStream),
            Stream.map(([aisles, aliases]) =>
              autocomplete(aisles, aliases, query),
            ),
            Stream.orDie,
            Stream.provideContext(context),
          ),
    ),
  )
}
