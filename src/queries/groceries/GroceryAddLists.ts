import { PANTRY_GROCERY_LIST_NAME } from "#domain/GroceryItem"
import { Query } from "@effect/ui"
import { Effect, Schema, Stream } from "effect"
import { listNamesStream } from "../../groceries/services/groceries.ts"

/** The lists recipe ingredients can go on: every list but the pantry, with
 * `null` for the default one */
export class GroceryAddLists extends Query.StreamService<GroceryAddLists>()(
  "groceries/GroceryAddLists",
  { success: Schema.Array(Schema.NullOr(Schema.String)) },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<Stream.Services<typeof listNamesStream>>(),
      (context) => () =>
        listNamesStream.pipe(
          Stream.map((names) =>
            names.filter((name) => name !== PANTRY_GROCERY_LIST_NAME),
          ),
          Stream.orDie,
          Stream.provideContext(context),
        ),
    ),
  )
}
