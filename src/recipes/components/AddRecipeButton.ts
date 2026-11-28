import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import {
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogViewportClass,
} from "#components/ui/dialog"
import { inputClass, labelClass } from "#components/ui/input"
import { IsAiEnabled } from "#queries/ai/IsAiEnabled"
import { Command, Component, Router, UiSchema } from "@effect/ui"
import { Dialog, Menu } from "@effect/ui-kit"
import { Html, HtmlFiles } from "@effect/ui/html"
import { Effect, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { IconNode } from "lucide"
import { Earth, Form, Image, Plus } from "lucide"
import { AppRoute } from "../../routes.ts"
import { isAiEnabled } from "../../ai/services/AiHelpers.ts"
import { createRecipeFromUrl, recipeFromImages } from "../services/actions.ts"

const withContext = <R>() => Effect.context<R>()
const toFileList = (files: ReadonlyArray<File>): FileList => {
  const transfer = new DataTransfer()
  for (const file of files) transfer.items.add(file)
  return transfer.files
}
/** Queues a link for the extractor, which adds the recipe when it's read */
export class ImportRecipeFromUrl extends Command.Service<ImportRecipeFromUrl>()(
  "recipes/ImportRecipeFromUrl",
  { args: { url: Schema.String } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<Effect.Services<ReturnType<typeof createRecipeFromUrl>>>(),
      (context) =>
        ({ url }) =>
          createRecipeFromUrl(url).pipe(
            Effect.provideContext(context),
            Effect.ignore({ log: true }),
          ),
    ),
  )
}
/** Reads recipes from photos with the AI; the toast reports how it went */
export class ImportRecipeFromImages extends Command.Service<ImportRecipeFromImages>()(
  "recipes/ImportRecipeFromImages",
  { args: { files: Schema.Array(Schema.instanceOf(File)) } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<Effect.Services<ReturnType<typeof recipeFromImages>>>(),
      (context) =>
        ({ files }) =>
          recipeFromImages(toFileList(files)).pipe(
            Effect.provideContext(context),
            Effect.ignore({ log: true }),
          ),
    ),
  )
}

/** Reads whether a key is stored, for a pick made before the query loaded */
export class CheckAiEnabled extends Command.Service<CheckAiEnabled>()(
  "recipes/CheckAiEnabled",
  { success: Schema.Boolean },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<Effect.Services<typeof isAiEnabled>>(),
      (context) => () =>
        isAiEnabled.pipe(Effect.orDie, Effect.provideContext(context)),
    ),
  )
}

const urlHint = "Enter a web address, like https://example.com/recipe"
const urlInvalid = "That doesn't look like a web address."

/**
 * Accepts an address with or without its scheme; anything that isn't a web
 * page is rejected before it reaches the extractor.
 */
export const parseRecipeUrl = (input: string): string | null => {
  const trimmed = input.trim()
  if (trimmed === "") return null
  try {
    const url = new URL(
      /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`,
    )
    if (url.protocol !== "http:" && url.protocol !== "https:") return null
    if (!url.hostname.includes(".")) return null
    return url.href
  } catch {
    return null
  }
}

const MenuItem = Schema.Literals(["url", "images", "scratch"])
type MenuItem = typeof MenuItem.Type

const menuItems: ReadonlyArray<{
  readonly value: MenuItem
  readonly label: string
  readonly icon: IconNode
}> = [
  { value: "url", label: "From URL", icon: Earth },
  { value: "images", label: "From images", icon: Image },
  { value: "scratch", label: "From scratch", icon: Form },
]

export const AddRecipeButtonMessage = UiSchema.TaggedEnum({
  RequestedOpenMenu: {},
  RequestedCloseMenu: {},
  // `aiEnabled` is filled in when the pick had to wait for the stored key
  PickedMenuItem: {
    item: MenuItem,
    aiEnabled: Schema.optional(Schema.Boolean),
  },
  ChoseImages: { files: Schema.Array(Schema.instanceOf(File)) },
  RequestedCloseUrlDialog: {},
  UpdatedUrl: { value: Schema.String },
  SubmittedUrl: {},
})

const AddRecipeButtonDef = Html.component({
  name: "AddRecipeButton",
  // The header's round button by default; `large` is the empty list's
  props: Schema.Struct({ large: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({
    menuOpen: Schema.Boolean,
    urlOpen: Schema.Boolean,
    url: Schema.String,
    // A refused address marks the field with the invalid ring and a nudge,
    // so the layout never shifts; the words go to screen readers
    invalid: Schema.Boolean,
  }),
  message: AddRecipeButtonMessage,
  queries: {
    aiEnabled: { query: IsAiEnabled, args: () => ({}), restore: false },
  },
  restore: false,
})

const toSettings = Router.push(AppRoute, AppRoute.Settings()).pipe(
  Command.asNoop,
)

const closedUrlDialog = { urlOpen: false, url: "", invalid: false } as const

const pickedMenuItem = AddRecipeButtonDef.update(
  "PickedMenuItem",
  ($, { item, aiEnabled }) => {
    const closed = $.evolve({ menuOpen: false })
    if (item === "scratch") {
      return closed.run(
        Router.push(AppRoute, AppRoute.AddRecipe()).pipe(Command.asNoop),
      )
    }
    // A pick made before the key has loaded waits for it, so a quick tap
    // after a reload goes where the stored key says
    const loaded = $.queries.aiEnabled
    const enabled =
      aiEnabled ?? (AsyncResult.isSuccess(loaded) ? loaded.value : undefined)
    if (enabled === undefined) {
      return closed.run(
        CheckAiEnabled.make({}).pipe(
          Command.map((aiEnabled) =>
            AddRecipeButtonMessage.PickedMenuItem({ item, aiEnabled }),
          ),
        ),
      )
    }
    // Without AI the imports stay on offer and lead to its settings
    if (!enabled) return closed.run(toSettings)
    return item === "url"
      ? $.evolve({ menuOpen: false, urlOpen: true })
      : closed.run(
          HtmlFiles.pick(
            ({ files }) => AddRecipeButtonMessage.ChoseImages({ files }),
            { accept: ["image/*", "android/allowCamera"], multiple: true },
          ),
        )
  },
)

const submittedUrl = AddRecipeButtonDef.update("SubmittedUrl", ($) => {
  const url = parseRecipeUrl($.model.url)
  return url === null
    ? $.evolve({ invalid: true })
    : $.evolve(closedUrlDialog).run(ImportRecipeFromUrl.make({ url }))
})

// A round button on phones and tablets; on desktops there's room for its name
const largeTriggerClass =
  "bg-primary hover:bg-primary/90 h-12 px-6 rounded-full shadow-none [&_svg]:transition-transform [&_svg]:duration-300 [&_svg]:ease-spring motion-safe:[&[data-popup-open]_svg]:rotate-45"

const addMenu = AddRecipeButtonDef.fragment(
  (h, open: boolean, large: boolean) =>
    Menu(h, {
      props: {
        open,
        items: menuItems.map(({ value, label }) => ({ value, label })),
        sideOffset: 4,
      },
      onEmit: {
        RequestedOpen: () => AddRecipeButtonMessage.RequestedOpenMenu(),
        RequestedClose: () => AddRecipeButtonMessage.RequestedCloseMenu(),
        Picked: ({ value }) => {
          const item = menuItems.find((item) => item.value === value)
          return item === undefined
            ? undefined
            : AddRecipeButtonMessage.PickedMenuItem({ item: item.value })
        },
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      view: (menu) =>
        h.div(
          menu
            .trigger({ element: h.button })
            .attrs({
              type: "button",
              "aria-label": large ? undefined : "Add recipe",
            })
            .class(
              large
                ? buttonClass({}, largeTriggerClass)
                : buttonClass(
                    { size: "sm" },
                    "bg-primary hover:bg-primary/90 size-10 rounded-full shadow-none lg:w-auto lg:px-4 lg:text-sm [&_svg]:transition-transform [&_svg]:duration-300 [&_svg]:ease-spring motion-safe:[&[data-popup-open]_svg]:rotate-45",
                  ),
            )
            .children(
              Icon(h, Plus),
              large
                ? "Add Recipe"
                : h.span.class("hidden lg:inline").children("Add recipe"),
            ),
          menu
            .positioner(h.div)
            .class("z-50")
            .children(
              menu
                .popup(h.div)
                .class(
                  "min-w-32 rounded-md border bg-popover p-1 text-popover-foreground shadow-md outline-none motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95",
                )
                .children(
                  menuItems.map(({ value, label, icon }) =>
                    menu
                      .item({ element: h.div, value })
                      .key(value)
                      .class(
                        "relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground",
                      )
                      .children(Icon(h, icon), label),
                  ),
                ),
            ),
        ),
    }),
)

const urlDialog = AddRecipeButtonDef.fragment(
  (h, model: typeof AddRecipeButtonDef.model.Type) => {
    const inputId = h.id("url")
    const hintId = h.id("url-hint")
    return Dialog(h, {
      props: { open: model.urlOpen },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => AddRecipeButtonMessage.RequestedCloseUrlDialog(),
        Settled: () => undefined,
      },
      view: (dialog) =>
        h.div.class("contents").children(
          dialog.portal(h.dialog)?.children(
            dialog.backdrop(h.div)?.class(dialogBackdropClass),
            dialog
              .viewport(h.div)
              .class(dialogViewportClass)
              .children(
                dialog
                  .popup(h.div)
                  .class(
                    dialogPopupClass(
                      "w-[calc(100%-2rem)] max-w-sm rounded-2xl",
                    ),
                  )
                  .children(
                    h.form
                      .class("contents")
                      .on("submit", AddRecipeButtonMessage.SubmittedUrl())
                      .children(
                        h.div
                          .class(dialogHeaderClass, "text-left sm:text-left")
                          .children(
                            dialog
                              .title(h.h2)
                              .class(
                                "font-display text-[22px] font-medium tracking-tight",
                              )
                              .children("Add from a link"),
                            dialog
                              .description(h.p)
                              .class(dialogDescriptionClass)
                              .children(
                                "Paste the address of a recipe page and Cheffect will read it for you.",
                              ),
                          ),
                        h.div.class("flex flex-col gap-2").children(
                          h.label
                            .attr("for", inputId)
                            .class(labelClass())
                            .children("Recipe link"),
                          dialog
                            .initialFocus(h.input)
                            .attrs({
                              id: inputId,
                              type: "text",
                              inputmode: "url",
                              autocomplete: "off",
                              autocapitalize: "off",
                              spellcheck: "false",
                              placeholder: "https://",
                              "aria-invalid": model.invalid
                                ? "true"
                                : undefined,
                              "aria-describedby": hintId,
                            })
                            .class(
                              inputClass(
                                model.invalid && "motion-safe:animate-nudge",
                              ),
                            )
                            .value(model.url)
                            .on("input", ({ value }) =>
                              AddRecipeButtonMessage.UpdatedUrl({ value }),
                            ),
                          h.p
                            .attrs({ id: hintId, "aria-live": "polite" })
                            .class("sr-only")
                            .children(
                              model.invalid
                                ? `${urlInvalid} ${urlHint}`
                                : urlHint,
                            ),
                        ),
                        h.div.class(dialogFooterClass, "gap-2").children(
                          dialog
                            .close(h.button)
                            .attr("type", "button")
                            .class(buttonClass({ variant: "outline" }))
                            .children("Cancel"),
                          h.button
                            .attr("type", "submit")
                            .class(buttonClass({}))
                            .children("Add recipe"),
                        ),
                      ),
                  ),
              ),
          ),
        ),
    })
  },
)

/**
 * Adds a recipe: read from a link or from photos by the AI, or typed in.
 * Sits in the app's header.
 */
export const AddRecipeButtonNoDeps = AddRecipeButtonDef.make({
  init: () => ({
    menuOpen: false,
    urlOpen: false,
    url: "",
    invalid: false,
  }),
  update: {
    RequestedOpenMenu: ($) => $.evolve({ menuOpen: true }),
    RequestedCloseMenu: ($) => $.evolve({ menuOpen: false }),
    PickedMenuItem: pickedMenuItem,
    ChoseImages: ($, { files }) =>
      files.length === 0
        ? $.model
        : $.run(ImportRecipeFromImages.make({ files })),
    RequestedCloseUrlDialog: ($) => $.evolve(closedUrlDialog),
    UpdatedUrl: ($, { value }) => $.evolve({ url: value, invalid: false }),
    SubmittedUrl: submittedUrl,
  },
  view: (h, model) =>
    h.div
      .class("contents")
      .children(
        addMenu(h, model.menuOpen, h.props.large ?? false),
        urlDialog(h, model),
      ),
})

export const AddRecipeButton = AddRecipeButtonNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      IsAiEnabled.layer,
      CheckAiEnabled.layer,
      ImportRecipeFromUrl.layer,
      ImportRecipeFromImages.layer,
    ),
  ),
)
