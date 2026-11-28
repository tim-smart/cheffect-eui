import { idEquals } from "#domain/Id"
import type { Menu, MenuId } from "#domain/Menu"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import { writeEvent } from "../../database/services/EventLog.ts"
import { navigate } from "../../lib/navigation.ts"
import { confirm } from "../../lib/writes.ts"
import { recipesStream } from "../../recipes/services/runtime.ts"
import { AppRoute } from "../../routes.ts"
import {
  MenuDayNoteEvent,
  MenuEntryEvent,
  MenuEvent,
  menuUpdate,
} from "./Events.ts"
import { dayPreviews, menuDetail, MenuRepo, recipeCounts } from "./Repo.ts"

// Reads

const menusStream = MenuRepo.useSync((_) => _.menusStream).pipe(Stream.unwrap)
const entriesStream = MenuRepo.useSync((_) => _.entriesStream).pipe(
  Stream.unwrap,
)
const notesStream = MenuRepo.useSync((_) => _.notesStream).pipe(Stream.unwrap)

const stateStream = menusStream.pipe(
  Stream.zipLatest(entriesStream),
  Stream.zipLatest(notesStream),
  Stream.zipLatest(recipesStream),
  Stream.map(([[[menus, entries], notes], recipes]) => ({
    menus,
    entries,
    notes,
    recipes,
  })),
)

/** Every menu, by name, with how many recipes each shows and the recipe each
 * of its days shows first, keyed by the menu's id string */
export const menuListStream = menusStream.pipe(
  // The counts and previews also need the entries, notes and recipes, so
  // the menus show first, without them, rather than waiting
  Stream.zipLatest(
    Stream.concat(
      Stream.make(undefined),
      entriesStream.pipe(
        Stream.zipLatest(notesStream),
        Stream.zipLatest(recipesStream),
      ),
    ),
  ),
  Stream.map(([menus, rest]) => {
    if (rest === undefined) return { menus: menus.all, details: undefined }
    const [[entries, notes], recipes] = rest
    const state = { menus, entries, notes, recipes }
    return {
      menus: menus.all,
      details: {
        recipeCounts: recipeCounts(state),
        dayPreviews: dayPreviews(state),
      },
    }
  }),
)

/** A menu with the entries and notes it shows, or none when it doesn't exist */
export const menuByIdStream = (id: string) =>
  stateStream.pipe(Stream.map((state) => menuDetail(state, id)))

// Writes

// Lowering `days` removes the menu's entries and notes on the dropped days,
// then updates the menu. The handlers don't cascade a shrink: a remove for
// each row this device can see means an entry or note written concurrently on
// another device survives, past the last day where reads don't show it.
export const setMenuDays = Effect.fnUntraced(function* (
  menu: Menu,
  days: number,
) {
  if (!Number.isInteger(days) || days < 1 || days === menu.days) return
  if (days < menu.days) {
    const repo = yield* MenuRepo
    for (const entry of yield* repo.entries) {
      if (!idEquals(entry.menuId, menu.id) || entry.day <= days) continue
      yield* writeEvent(
        MenuEntryEvent.remove({ id: entry.id, menuId: entry.menuId }),
      )
    }
    for (const note of yield* repo.notes) {
      if (!idEquals(note.menuId, menu.id) || note.day <= days) continue
      yield* writeEvent(
        MenuDayNoteEvent.remove({ id: note.id, menuId: note.menuId }),
      )
    }
  }
  yield* writeEvent(
    menuUpdate({ ...menu, days, updatedAt: yield* DateTime.now }),
  )
})

/**
 * Asks, then removes a menu. From the menu's own page, `leave` goes back to
 * the list; the event is written first, as leaving the page stops its
 * Commands.
 */
export const removeMenu = Effect.fnUntraced(function* (
  id: MenuId,
  options: { readonly leave: boolean },
) {
  if (!(yield* confirm("Are you sure you want to remove this menu?"))) return
  yield* writeEvent(MenuEvent.remove({ id }))
  if (options.leave) navigate(AppRoute.print(AppRoute.Menus()))
})
