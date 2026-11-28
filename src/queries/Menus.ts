import { Command, Query } from "@effect/ui"
import { DateTime, Effect, Option, Schema, Stream } from "effect"
import { Menu, MenuId } from "@/domain/Menu"
import { MenuDayNote } from "@/domain/MenuDayNote"
import { MenuEntry, MenuEntryId } from "@/domain/MenuEntry"
import { Recipe, RecipeId } from "@/domain/Recipe"
import { writeEvent } from "@/EventLog"
import { uuidString } from "@/lib/Id"
import { navigate } from "@/lib/navigation"
import {
  MenuDayNoteEvent,
  MenuEntryEvent,
  MenuEvent,
  menuDayNoteUpdate,
  menuEntryDay,
  menuUpdate,
} from "@/Menus/Events"
import { menuByIdStream, menuListStream, setMenuDays } from "@/Menus/menus"
import { MenuRepo } from "@/Menus/Repo"
import type { RecipeRepo } from "@/Recipes/Repo"
import { AppRoute } from "@/routes"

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

// Writes
//
// A write that fails is logged, as the reference app did, and the menu shows
// what was written.

type WriteServices = Effect.Services<ReturnType<typeof writeEvent>>

const writer = <Args, R extends WriteServices | MenuRepo>(
  body: (args: Args) => Effect.Effect<void, unknown, R>,
) =>
  Effect.map(
    Effect.context<R>(),
    (context) => (args: Args) =>
      body(args).pipe(
        Effect.catchCause(Effect.logWarning),
        Effect.provideContext(context),
      ),
  )

const confirm = (message: string) =>
  Effect.sync(() => typeof window !== "undefined" && window.confirm(message))

export class CreateMenu extends Command.Service<CreateMenu>()(
  "menus/CreateMenu",
  { args: { name: Schema.String } },
) {
  static readonly layer = this.toLayer(
    writer(({ name }: { readonly name: string }) =>
      writeEvent(MenuEvent.set(Menu.fromForm({ name: name.trim() }))),
    ),
  )
}

export class RenameMenu extends Command.Service<RenameMenu>()(
  "menus/RenameMenu",
  { args: { menu: Menu, name: Schema.String } },
) {
  static readonly layer = this.toLayer(
    writer(({ menu, name }: { readonly menu: Menu; readonly name: string }) =>
      Effect.gen(function* () {
        const trimmed = name.trim()
        if (trimmed === "" || trimmed === menu.name) return
        yield* writeEvent(
          menuUpdate({
            ...menu,
            name: trimmed,
            updatedAt: yield* DateTime.now,
          }),
        )
      }),
    ),
  )
}

/**
 * Asks, then removes a menu. From the menu's own page, `leave` goes back to
 * the list first.
 */
export class RemoveMenu extends Command.Service<RemoveMenu>()(
  "menus/RemoveMenu",
  { args: { id: MenuId, leave: Schema.Boolean } },
) {
  static readonly layer = this.toLayer(
    writer(({ id, leave }: { readonly id: MenuId; readonly leave: boolean }) =>
      Effect.gen(function* () {
        if (!(yield* confirm("Are you sure you want to remove this menu?"))) {
          return
        }
        // Written before leaving, as leaving the page stops its Commands
        yield* writeEvent(MenuEvent.remove({ id }))
        if (leave) navigate(AppRoute.print(AppRoute.Menus()))
      }),
    ),
  )
}

/** Changes how many days a menu has; fewer drops the days past the end */
export class SetMenuDays extends Command.Service<SetMenuDays>()(
  "menus/SetMenuDays",
  { args: { menu: Menu, days: Schema.Finite } },
) {
  static readonly layer = this.toLayer(
    writer(({ menu, days }: { readonly menu: Menu; readonly days: number }) =>
      setMenuDays(menu, days),
    ),
  )
}

export class AddMenuEntry extends Command.Service<AddMenuEntry>()(
  "menus/AddMenuEntry",
  { args: { menuId: MenuId, recipeId: RecipeId, day: Schema.Finite } },
) {
  static readonly layer = this.toLayer(
    writer(
      (entry: {
        readonly menuId: MenuId
        readonly recipeId: RecipeId
        readonly day: number
      }) => writeEvent(MenuEntryEvent.set(MenuEntry.fromForm(entry))),
    ),
  )
}

export class RemoveMenuEntry extends Command.Service<RemoveMenuEntry>()(
  "menus/RemoveMenuEntry",
  { args: { id: MenuEntryId, menuId: MenuId } },
) {
  static readonly layer = this.toLayer(
    writer((key: { readonly id: MenuEntryId; readonly menuId: MenuId }) =>
      writeEvent(MenuEntryEvent.remove(key)),
    ),
  )
}

/** Moves an entry to another day of its menu */
export class MoveMenuEntry extends Command.Service<MoveMenuEntry>()(
  "menus/MoveMenuEntry",
  { args: { id: MenuEntryId, menuId: MenuId, day: Schema.Finite } },
) {
  static readonly layer = this.toLayer(
    writer(
      ({
        id,
        menuId,
        day,
      }: {
        readonly id: MenuEntryId
        readonly menuId: MenuId
        readonly day: number
      }) =>
        Effect.gen(function* () {
          yield* writeEvent(
            menuEntryDay({ id, menuId }, day, yield* DateTime.now),
          )
          if (typeof navigator !== "undefined" && "vibrate" in navigator) {
            navigator.vibrate(3)
          }
        }),
    ),
  )
}

/**
 * Writes a menu day's note as typed: an empty one removes the day's note,
 * and one that hasn't changed writes nothing
 */
export class SaveMenuDayNote extends Command.Service<SaveMenuDayNote>()(
  "menus/SaveMenuDayNote",
  { args: { menuId: MenuId, day: Schema.Finite, note: Schema.String } },
) {
  static readonly layer = this.toLayer(
    writer(
      ({
        menuId,
        day,
        note,
      }: {
        readonly menuId: MenuId
        readonly day: number
        readonly note: string
      }) =>
        Effect.gen(function* () {
          const trimmed = note.trim()
          const detail = yield* MenuRepo.use((repo) =>
            repo.byId(uuidString(menuId)),
          )
          const existing = Option.flatMapNullishOr(detail, ({ notes }) =>
            notes.find((note) => note.day === day),
          ).pipe(Option.getOrUndefined)
          if (trimmed.length === 0) {
            if (existing) {
              yield* writeEvent(
                MenuDayNoteEvent.remove({ id: existing.id, menuId }),
              )
            }
            return
          }
          if (existing) {
            if (existing.note === trimmed) return
            yield* writeEvent(
              menuDayNoteUpdate(menuId, {
                ...existing,
                note: trimmed,
                updatedAt: yield* DateTime.now,
              }),
            )
            return
          }
          yield* writeEvent(
            MenuDayNoteEvent.set(
              MenuDayNote.fromForm({ menuId, day, note: trimmed }),
            ),
          )
        }),
    ),
  )
}
