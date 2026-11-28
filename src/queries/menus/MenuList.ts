import { Menu } from "#domain/Menu"
import { Recipe } from "#domain/Recipe"
import { Query } from "@effect/ui"
import { Effect, Schema, Stream } from "effect"
import { MenuRepo } from "../../menus/services/Repo.ts"
import { menuListStream } from "../../menus/services/menus.ts"
import type { RecipeRepo } from "../../recipes/services/Repo.ts"

export const MenuListValue = Schema.Struct({
  /** By name */
  menus: Schema.Array(Menu),
  /** How many recipes each menu shows, by the menu's id string */
  recipeCounts: Schema.Record(Schema.String, Schema.Finite),
  /** The recipe each day of each menu shows first, from day 1, by the
   * menu's id string; `null` where nothing is planned */
  dayPreviews: Schema.Record(
    Schema.String,
    Schema.Array(Schema.NullOr(Recipe)),
  ),
})
export type MenuListValue = typeof MenuListValue.Type
/** Every menu, with what its tile shows. Follows the EventLog. */
export class MenuList extends Query.StreamService<MenuList>()(
  "menus/MenuList",
  { success: MenuListValue },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<MenuRepo | RecipeRepo>(),
      (context) => () =>
        menuListStream.pipe(
          Stream.map(({ menus, recipeCounts, dayPreviews }): MenuListValue => ({
            menus,
            recipeCounts: Object.fromEntries(recipeCounts),
            dayPreviews: Object.fromEntries(
              [...dayPreviews].map(([id, recipes]) => [
                id,
                recipes.map((recipe) => recipe ?? null),
              ]),
            ),
          })),
          Stream.orDie,
          Stream.provideContext(context),
        ),
    ),
  )
}
