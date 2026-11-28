import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import {
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
  dialogViewportClass,
} from "#components/ui/dialog"
import { inputClass, labelClass } from "#components/ui/input"
import { SettingName, SettingText } from "#queries/settings/SettingText"
import { Command, Component, Head, UiSchema } from "@effect/ui"
import { AlertDialog, Combobox, Menu, Select } from "@effect/ui-kit"
import { Html, HtmlFiles } from "@effect/ui/html"
import { countries } from "country-data-list"
import { Context, Effect, Layer, Option, Redacted, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { IconNode } from "lucide"
import {
  Check,
  ChevronDown,
  ChevronsUpDown,
  Import,
  MoreVertical,
  Search,
  Share,
} from "lucide"
import { clearAiMemory } from "../../aiChat/services/runtime.ts"
import type { AppServices } from "../../AppServices.ts"
import { cn } from "../../lib/utils.ts"
import { importPaprika } from "../../recipes/services/actions.ts"
import {
  exportAllData,
  importAllData,
  textSettings,
} from "../../settings/services/Settings.ts"
import { SyncSettings } from "../../sync/components/SyncSettings.ts"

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

// Setting fields
//
// Each field is a small component of its own: it holds what's typed until
// it's saved, on blur, Enter or a pick. The text is Redacted, as the API key
// is one of them, which keeps the fields out of history.

const SettingFieldMessage = UiSchema.TaggedEnum({
  UpdatedText: { text: Schema.Redacted(Schema.String) },
  RequestedSave: {},
})

const SettingFieldNoDeps = Html.component({
  name: "SettingField",
  props: Schema.Struct({
    name: SettingName,
    label: Schema.String,
    type: Schema.Literals(["text", "url", "password"]),
  }),
  model: Schema.Struct({
    // What's typed; null until it's edited, showing what's stored
    draft: Schema.NullOr(Schema.Redacted(Schema.String)),
  }),
  message: SettingFieldMessage,
  queries: {
    value: {
      query: SettingText,
      args: ({ props }) => ({ name: props.name }),
      restore: false,
    },
  },
}).make({
  init: () => ({ draft: null }),
  update: {
    UpdatedText: ($, { text }) => $.evolve({ draft: text }),
    RequestedSave: ($) =>
      $.model.draft === null
        ? $.model
        : $.run(
            SaveSettingText.make({ name: $.props.name, text: $.model.draft }),
          ),
  },
  view: (h, model) => {
    const stored = h.queries.value
    const label = h.label
      .attr("for", h.props.name)
      .class(labelClass())
      .children(h.props.label)
    // The field waits for what's stored, so it never shows empty first
    if (model.draft === null && !AsyncResult.isSuccess(stored)) {
      return h.div
        .class("flex flex-col gap-2")
        .children(label, h.div.class(cn(inputClass(), "opacity-50")))
    }
    const value =
      model.draft !== null
        ? Redacted.value(model.draft)
        : AsyncResult.isSuccess(stored)
          ? Redacted.value(stored.value)
          : ""
    // Saved on blur or Enter, as the reference app does
    return h.div.class("flex flex-col gap-2").children(
      label,
      h.input
        .attrs({ id: h.props.name, type: h.props.type })
        .class(inputClass())
        .value(value)
        .on("input", ({ value }) =>
          SettingFieldMessage.UpdatedText({ text: Redacted.make(value) }),
        )
        .on("keydown", ({ key }) =>
          key === "Enter" ? SettingFieldMessage.RequestedSave() : undefined,
        )
        .on("blur", SettingFieldMessage.RequestedSave()),
    )
  },
})

const SettingField = SettingFieldNoDeps.pipe(
  Component.provide(Layer.mergeAll(SettingText.layer, SaveSettingText.layer)),
)

const days = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
]
const weekDayOptions = days.map((day, index) => ({
  label: day,
  value: index.toString(),
}))

const popupClass =
  "bg-popover text-popover-foreground rounded-md border shadow-md outline-none origin-(--transform-origin) motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95"

// The browser gives a popover a border, padding, a background and a scroll
const positionerClass =
  "z-50 m-0 border-0 bg-transparent p-0 overflow-visible outline-none"

const itemClass =
  "relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-hidden select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50"

const WeekStartFieldMessage = UiSchema.TaggedEnum({
  RequestedOpenSelect: {},
  RequestedCloseSelect: {},
  PickedSelectChoice: { value: Schema.String },
})

const WeekStartFieldNoDeps = Html.component({
  name: "WeekStartField",
  model: Schema.Struct({ open: Schema.Boolean }),
  message: WeekStartFieldMessage,
  queries: {
    value: {
      query: SettingText,
      args: () => ({ name: "mealPlanWeekStart" as const }),
      restore: false,
    },
  },
  restore: () => ({ open: false }),
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpenSelect: ($) => $.evolve({ open: true }),
    RequestedCloseSelect: ($) => $.evolve({ open: false }),
    PickedSelectChoice: ($, { value }) =>
      $.evolve({ open: false }).run(
        SaveSettingText.make({
          name: "mealPlanWeekStart",
          text: Redacted.make(value),
        }),
      ),
  },
  view: (h, model) => {
    const stored = h.queries.value
    const value = AsyncResult.isSuccess(stored)
      ? Redacted.value(stored.value)
      : "0"
    return Select(h, {
      props: { open: model.open, value, items: weekDayOptions },
      onEmit: {
        RequestedOpen: () => WeekStartFieldMessage.RequestedOpenSelect(),
        RequestedClose: () => WeekStartFieldMessage.RequestedCloseSelect(),
        Picked: ({ value }) =>
          typeof value === "string"
            ? WeekStartFieldMessage.PickedSelectChoice({ value })
            : undefined,
        Settled: () => undefined,
      },
      view: (select) =>
        h.div.class("flex flex-col gap-2").children(
          select.label(h.div).class(labelClass()).children("Week start"),
          select
            .trigger(h.button)
            .class(
              "border-input data-[placeholder]:text-muted-foreground bg-card dark:bg-black/40 inset-shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:inset-shadow-none dark:shadow-[inset_0_1px_3px_rgb(0_0_0/0.6),inset_0_-1px_0_rgb(255_255_255/0.07)] flex h-9 w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm whitespace-nowrap transition-[color,box-shadow,background-color] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] cursor-pointer",
            )
            .children(
              select.value(h.span).class("line-clamp-1"),
              select.icon(h.span).children(
                Icon(h, ChevronDown, {
                  class: "size-4 text-muted-foreground opacity-50",
                }),
              ),
            ),
          select
            .positioner(h.div)
            .class(positionerClass)
            .children(
              select
                .popup(h.div)
                .class(
                  popupClass,
                  "min-w-(--anchor-width) max-h-(--available-height) overflow-y-auto p-1",
                )
                .children(
                  weekDayOptions.map(({ label, value }) =>
                    select
                      .item({ element: h.div, value })
                      .class(itemClass)
                      .children(
                        select.itemText(h.div).children(label),
                        h.span
                          .class(
                            "absolute right-2 flex size-3.5 items-center justify-center",
                          )
                          .children(
                            select
                              .itemIndicator({ element: h.span, value })
                              ?.children(Icon(h, Check, { class: "size-4" })),
                          ),
                      ),
                  ),
                ),
            ),
        ),
    })
  },
})

const WeekStartField = WeekStartFieldNoDeps.pipe(
  Component.provide(Layer.mergeAll(SettingText.layer, SaveSettingText.layer)),
)

const countryOptions = countries.all
  .filter(
    (country) =>
      country.emoji && country.status !== "deleted" && country.ioc !== "PRK",
  )
  .map((country) => ({
    label: `${country.emoji} ${country.name}`,
    value: country.name,
  }))

const CountryFieldMessage = UiSchema.TaggedEnum({
  RequestedOpenCountries: {},
  RequestedCloseCountries: {},
  PickedCountry: { value: Schema.NullOr(Schema.String) },
  RequestedCountryQuery: { query: Schema.String },
})

const CountryFieldNoDeps = Html.component({
  name: "CountryField",
  model: Schema.Struct({ open: Schema.Boolean, query: Schema.String }),
  message: CountryFieldMessage,
  queries: {
    value: {
      query: SettingText,
      args: () => ({ name: "aiCountry" as const }),
      restore: false,
    },
  },
  restore: () => ({ open: false, query: "" }),
}).make({
  init: () => ({ open: false, query: "" }),
  update: {
    RequestedOpenCountries: ($) => $.evolve({ open: true }),
    RequestedCloseCountries: ($) => $.evolve({ open: false, query: "" }),
    RequestedCountryQuery: ($, { query }) => $.evolve({ query }),
    // Picking the country that's set clears it
    PickedCountry: ($, { value }) => {
      const stored = $.queries.value
      const current = AsyncResult.isSuccess(stored)
        ? Redacted.value(stored.value)
        : ""
      const next = value === null || value === current ? "" : value
      return $.evolve({ open: false, query: "" }).run(
        SaveSettingText.make({ name: "aiCountry", text: Redacted.make(next) }),
      )
    },
  },
  view: (h, model) => {
    const stored = h.queries.value
    const value = AsyncResult.isSuccess(stored)
      ? Redacted.value(stored.value)
      : ""
    const selected = countryOptions.find((option) => option.value === value)
    return Combobox(h, {
      props: {
        open: model.open,
        inputValue: model.query,
        value: selected === undefined ? null : value,
        items: countryOptions,
        inputInPopup: true,
        placeholder: "Select Country...",
        side: "bottom",
        align: "start",
        sideOffset: 4,
      },
      onEmit: {
        RequestedOpen: () => CountryFieldMessage.RequestedOpenCountries(),
        RequestedClose: () => CountryFieldMessage.RequestedCloseCountries(),
        Picked: ({ value }) =>
          CountryFieldMessage.PickedCountry({
            value: typeof value === "string" ? value : null,
          }),
        RequestedInputValue: ({ inputValue }) =>
          CountryFieldMessage.RequestedCountryQuery({ query: inputValue }),
        Highlighted: () => undefined,
        Settled: () => undefined,
      },
      view: (combobox) =>
        h.div.class("flex flex-col gap-2").children(
          combobox.label(h.div).class(labelClass()).children("Country"),
          combobox
            .trigger(h.button)
            .class(
              buttonClass(
                { variant: "outline" },
                "w-full justify-between dark:bg-input/30 font-normal",
              ),
            )
            .children(
              combobox.value(h.span).class("truncate"),
              combobox.icon(h.span).children(
                Icon(h, ChevronsUpDown, {
                  class: "ml-2 h-4 w-4 shrink-0 opacity-50",
                }),
              ),
            ),
          combobox
            .positioner(h.div)
            .class(positionerClass)
            .children(
              combobox
                .popup(h.div)
                .class(
                  popupClass,
                  "flex w-(--anchor-width) flex-col overflow-hidden",
                )
                .children(
                  h.div.class("flex items-center border-b px-3").children(
                    Icon(h, Search, {
                      class: "mr-2 h-4 w-4 shrink-0 opacity-50",
                    }),
                    combobox
                      .input(h.input)
                      .attr("placeholder", "Search country...")
                      .class(
                        "flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground",
                      ),
                  ),
                  combobox
                    .empty(h.div)
                    .class("py-6 text-center text-sm empty:hidden")
                    .children("None found."),
                  combobox
                    .list(h.div)
                    .class(
                      "max-h-[min(300px,var(--available-height))] overflow-y-auto overflow-x-hidden p-1 data-[empty]:hidden",
                    )
                    .children(
                      combobox.items.map(({ label, value }) =>
                        combobox
                          .item({ element: h.div, value })
                          .class(
                            "relative flex cursor-default gap-2 select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
                          )
                          .children(
                            Icon(h, Check, {
                              class: cn(
                                "mr-2 h-4 w-4 shrink-0",
                                value === selected?.value
                                  ? "opacity-100"
                                  : "opacity-0",
                              ),
                            }),
                            label,
                          ),
                      ),
                    ),
                ),
            ),
        ),
    })
  },
})

const CountryField = CountryFieldNoDeps.pipe(
  Component.provide(Layer.mergeAll(SettingText.layer, SaveSettingText.layer)),
)

// The page

// A titled card of controls; the caller's children land in the card. On
// desktops the section's name sits in a column beside it
const SettingSection = <M>(h: Html.H<M>, title: string) =>
  h.div
    .class(
      "rounded-xl bg-card overflow-hidden p-4 md:p-6 md:max-w-2xl flex flex-col gap-4",
    )
    .forward((card) =>
      h.div
        .class("md:grid md:grid-cols-[12rem_minmax(0,1fr)] md:gap-x-8")
        .children(
          h.h2
            .class(
              "font-display text-[22px] font-medium tracking-tight mb-2 md:mb-0 md:pt-4",
            )
            .children(title),
          card,
        ),
    )

const menuItems = [
  { value: "export", label: "Export all data", icon: Share },
  { value: "import-all", label: "Import all data", icon: Import },
  { value: "paprika", label: "Import from Paprika", icon: Import },
] satisfies ReadonlyArray<{
  value: string
  label: string
  icon: IconNode
}>

export const SettingsPageMessage = UiSchema.TaggedEnum({
  RequestedOpenMenu: {},
  RequestedCloseMenu: {},
  PickedMenuItem: { value: Schema.String },
  ChoseImportAllFiles: { files: Schema.Array(Schema.instanceOf(File)) },
  ChosePaprikaFiles: { files: Schema.Array(Schema.instanceOf(File)) },
  RequestedCloseImportConfirm: {},
  ClickedConfirmImport: {},
  CompletedImportHeldFile: {},
  ClickedResetMemory: {},
  RequestedCloseResetConfirm: {},
  ClickedConfirmReset: {},
})

export const SettingsPageNoDeps = Html.component({
  name: "SettingsPage",
  model: Schema.Struct({
    menuOpen: Schema.Boolean,
    // The picked file's name; it stays after closing so the dialog keeps
    // its text while it fades out
    importName: Schema.String,
    importConfirmOpen: Schema.Boolean,
    importing: Schema.Boolean,
    resetConfirmOpen: Schema.Boolean,
  }),
  message: SettingsPageMessage,
  restore: (model) => ({
    ...model,
    menuOpen: false,
    importConfirmOpen: false,
    importing: false,
    resetConfirmOpen: false,
  }),
}).make({
  init: () => ({
    menuOpen: false,
    importName: "",
    importConfirmOpen: false,
    importing: false,
    resetConfirmOpen: false,
  }),
  update: {
    RequestedOpenMenu: ($) => $.evolve({ menuOpen: true }),
    RequestedCloseMenu: ($) => $.evolve({ menuOpen: false }),
    PickedMenuItem: ($, { value }) => {
      const closed = $.evolve({ menuOpen: false })
      switch (value) {
        case "export":
          return closed.run(ExportAllData.make())
        case "import-all":
          return $.model.importing
            ? closed
            : closed.run(
                HtmlFiles.pick(
                  ({ files }) =>
                    SettingsPageMessage.ChoseImportAllFiles({ files }),
                  { accept: ["text/plain"] },
                ),
              )
        case "paprika":
          return closed.run(
            HtmlFiles.pick(
              ({ files }) => SettingsPageMessage.ChosePaprikaFiles({ files }),
              { accept: [".paprikarecipes", ".paprikarecipe"] },
            ),
          )
        default:
          return closed
      }
    },
    // The file waits in a service until the import is confirmed
    ChoseImportAllFiles: ($, { files: [file] }) =>
      file === undefined
        ? $.model
        : $.evolve({ importName: file.name, importConfirmOpen: true }).run(
            HoldImportFile.make({ file }),
          ),
    ChosePaprikaFiles: ($, { files: [file] }) =>
      file === undefined ? $.model : $.run(ImportPaprika.make({ file })),
    RequestedCloseImportConfirm: ($) => $.evolve({ importConfirmOpen: false }),
    ClickedConfirmImport: ($) =>
      $.evolve({ importConfirmOpen: false, importing: true }).run(
        ImportHeldFile.make().pipe(
          Command.as(SettingsPageMessage.CompletedImportHeldFile()),
        ),
      ),
    CompletedImportHeldFile: ($) => $.evolve({ importing: false }),
    ClickedResetMemory: ($) => $.evolve({ resetConfirmOpen: true }),
    RequestedCloseResetConfirm: ($) => $.evolve({ resetConfirmOpen: false }),
    ClickedConfirmReset: ($) =>
      $.evolve({ resetConfirmOpen: false }).run(ClearAiMemory.make()),
  },
  head: () => [Head.title("Settings")],
  view: (h, model) => {
    const menu = Menu(h, {
      props: {
        open: model.menuOpen,
        items: menuItems.map(({ value, label }) => ({
          value,
          label,
          disabled: value === "import-all" && model.importing,
        })),
        align: "end",
      },
      onEmit: {
        RequestedOpen: () => SettingsPageMessage.RequestedOpenMenu(),
        RequestedClose: () => SettingsPageMessage.RequestedCloseMenu(),
        Picked: ({ value }) => SettingsPageMessage.PickedMenuItem({ value }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      view: (settingsMenu) =>
        h.div(
          settingsMenu
            .trigger({ element: h.button })
            .attr("aria-label", "More actions")
            .class(buttonClass({ variant: "ghost", size: "sm" }, "p-2"))
            .children(Icon(h, MoreVertical, { class: "w-4 h-4" })),
          settingsMenu
            .positioner(h.div)
            .class("z-50")
            .children(
              settingsMenu
                .popup(h.div)
                .class(popupClass, "min-w-[8rem] p-1")
                .children(
                  menuItems.map(({ value, label, icon }) =>
                    settingsMenu
                      .item({ element: h.div, value })
                      .key(value)
                      .class(
                        "relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
                      )
                      .children(
                        Icon(h, icon, {
                          class: "size-4 text-muted-foreground",
                        }),
                        label,
                      ),
                  ),
                ),
            ),
        ),
    })

    const importConfirm = AlertDialog(h, {
      key: "import-all",
      props: { open: model.importConfirmOpen },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => SettingsPageMessage.RequestedCloseImportConfirm(),
        Settled: () => undefined,
      },
      view: (alertDialog) =>
        h.div.class("contents").children(
          alertDialog.portal(h.dialog)?.children(
            alertDialog.backdrop(h.div)?.class(dialogBackdropClass),
            alertDialog
              .viewport(h.div)
              .class(dialogViewportClass)
              .children(
                alertDialog
                  .popup(h.div)
                  .class(dialogPopupClass("sm:max-w-md"))
                  .children(
                    h.div
                      .class(dialogHeaderClass)
                      .children(
                        alertDialog
                          .title(h.h2)
                          .class(dialogTitleClass)
                          .children("Import all data?"),
                        alertDialog
                          .description(h.p)
                          .class(dialogDescriptionClass)
                          .children(
                            "Recipes, meal plans, menus and groceries from ",
                            h.span
                              .class("font-medium text-foreground break-words")
                              .children(model.importName),
                            " are merged into this device. Your settings and grocery aisles are replaced by the ones in the file. Anything deleted since the export doesn't come back.",
                          ),
                      ),
                    h.div.class(dialogFooterClass).children(
                      alertDialog
                        .initialFocus(alertDialog.close(h.button))
                        .class(
                          buttonClass({ variant: "outline" }, "mt-2 sm:mt-0"),
                        )
                        .children("Cancel"),
                      h.button
                        .attr("type", "button")
                        .class(buttonClass())
                        .on("click", SettingsPageMessage.ClickedConfirmImport())
                        .children("Import and replace settings"),
                    ),
                  ),
              ),
          ),
        ),
    })

    const resetConfirm = AlertDialog(h, {
      key: "reset-memory",
      props: { open: model.resetConfirmOpen },
      onEmit: {
        RequestedOpen: () => SettingsPageMessage.ClickedResetMemory(),
        RequestedClose: () => SettingsPageMessage.RequestedCloseResetConfirm(),
        Settled: () => undefined,
      },
      view: (alertDialog) =>
        h.div.class("contents").children(
          alertDialog
            .trigger(h.button)
            .class(buttonClass({ variant: "secondary" }, "mr-auto"))
            .children("Reset memory"),
          alertDialog.portal(h.dialog)?.children(
            alertDialog.backdrop(h.div)?.class(dialogBackdropClass),
            alertDialog
              .viewport(h.div)
              .class(dialogViewportClass)
              .children(
                alertDialog
                  .popup(h.div)
                  .class(dialogPopupClass("sm:max-w-md"))
                  .children(
                    h.div
                      .class(dialogHeaderClass)
                      .children(
                        alertDialog
                          .title(h.h2)
                          .class(dialogTitleClass)
                          .children("Clear AI memory?"),
                        alertDialog
                          .description(h.p)
                          .class(dialogDescriptionClass)
                          .children(
                            "It will forget all previous learnings like allergies and preferences.",
                          ),
                      ),
                    h.div.class(dialogFooterClass).children(
                      alertDialog
                        .initialFocus(alertDialog.close(h.button))
                        .class(
                          buttonClass({ variant: "outline" }, "mt-2 sm:mt-0"),
                        )
                        .children("Cancel"),
                      h.button
                        .attr("type", "button")
                        .class(buttonClass({ variant: "destructive" }))
                        .on("click", SettingsPageMessage.ClickedConfirmReset())
                        .children("Reset memory"),
                    ),
                  ),
              ),
          ),
        ),
    })

    return h.div.class("pb-content").children(
      h.header
        .class("bg-background sticky top-bar-offset z-10")
        .children(
          h.div
            .class("page-wide pt-3 pb-3 md:pt-6")
            .children(
              h.div
                .class("flex items-center justify-between md:min-h-11")
                .children(
                  h.div
                    .class("flex items-center gap-2")
                    .children(
                      h.h1
                        .class(
                          "font-display text-[26px] md:text-[32px] md:leading-none font-medium tracking-tight",
                        )
                        .children("Settings"),
                    ),
                  menu,
                  importConfirm,
                ),
            ),
        ),
      h.main
        .class("page-wide py-2 flex flex-col gap-6 md:gap-10 md:py-4")
        .children(
          SettingSection(h, "AI Settings").children(
            h.div.class("contents").children(
              SettingField(h, {
                key: "openAiApiKey",
                props: {
                  name: "openAiApiKey",
                  label: "OpenAI API key",
                  type: "password",
                },
              }),
              h.a
                .attrs({
                  href: "https://platform.openai.com/api-keys",
                  target: "_blank",
                  rel: "noopener noreferrer",
                })
                .class("text-sm text-muted-foreground hover:underline -mt-2")
                .children("Create an OpenAI API key"),
              SettingField(h, {
                key: "openAiApiUrl",
                props: {
                  name: "openAiApiUrl",
                  label: "OpenAI API URL",
                  type: "url",
                },
              }),
              SettingField(h, {
                key: "aiChatModel",
                props: {
                  name: "aiChatModel",
                  label: "AI chat model",
                  type: "text",
                },
              }),
              SettingField(h, {
                key: "openAiModel",
                props: {
                  name: "openAiModel",
                  label: "Extraction model",
                  type: "text",
                },
              }),
              CountryField(h, {}),
              resetConfirm,
            ),
          ),
          SettingSection(h, "Meal Plan").children(WeekStartField(h, {})),
          SettingSection(h, "Sync").children(SyncSettings(h, {})),
        ),
    )
  },
})

export const SettingsPage = SettingsPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ExportAllData.layer,
      ImportPaprika.layer,
      ClearAiMemory.layer,
      importAllLayer,
    ),
  ),
)
