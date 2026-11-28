import { Menu } from "#domain/Menu"
import { MenuDayNote } from "#domain/MenuDayNote"
import { MenuEntry } from "#domain/MenuEntry"
import { Query } from "@effect/ui"
import { Effect, Option, Schema, Stream } from "effect"
import { MenuRepo } from "../../menus/services/Repo.ts"
import { menuByIdStream } from "../../menus/services/menus.ts"
import type { RecipeRepo } from "../../recipes/services/Repo.ts"

export const MenuDetailValue = Schema.Struct({
  menu: Menu,
  /** By day, then recipe title, then newest first */
  entries: Schema.Array(MenuEntry),
  /** By day, then most recently updated first */
  notes: Schema.Array(MenuDayNote),
})
export type MenuDetailValue = typeof MenuDetailValue.Type
/** A menu with the entries and notes it shows, or `null` when there's no
 * such menu. Follows the EventLog. */
export class MenuById extends Query.StreamService<MenuById>()(
  "menus/MenuById",
  { args: { id: Schema.String }, success: Schema.NullOr(MenuDetailValue) },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<MenuRepo | RecipeRepo>(),
      (context) =>
        ({ id }) =>
          menuByIdStream(id).pipe(
            Stream.map(Option.getOrNull),
            Stream.orDie,
            Stream.provideContext(context),
          ),
    ),
  )
}
