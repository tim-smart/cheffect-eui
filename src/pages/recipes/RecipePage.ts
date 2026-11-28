import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import { checkboxClass, inputClass } from "#components/ui/input"
import { generateUuidBytes } from "#domain/Id"
import { Rating } from "#domain/Rating"
import { Recipe, RecipeIdFromString } from "#domain/Recipe"
import { Timer, TimerId } from "#domain/Timer"
import { CanConvertIngredients } from "#queries/recipes/CanConvertIngredients"
import { GetRecipeForDisplay } from "#queries/recipes/GetRecipeForDisplay"
import { RecipeCheckedIngredients } from "#queries/recipes/RecipeCheckedIngredients"
import { RecipeSelectedStep } from "#queries/recipes/RecipeSelectedStep"
import { ScreenWakeLock } from "#queries/recipes/ScreenWakeLock"
import { Command, Component, Head, Router, UiSchema } from "@effect/ui"
import { Menu, Popover } from "@effect/ui-kit"
import { Html, HtmlCommand, HtmlSubscription } from "@effect/ui/html"
import {
  BigDecimal,
  Context,
  DateTime,
  Duration,
  Effect,
  HashSet,
  Layer,
  Option,
  Schema,
} from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  ArrowLeft,
  ArrowLeftRight,
  Calendar,
  ChefHat,
  Ellipsis,
  EllipsisVertical,
  Link as LinkIcon,
  PencilLine,
  Plus,
  Share,
  SlidersHorizontal,
  SquarePen,
  Star,
  Trash,
} from "lucide"
import { writeEvent } from "../../database/services/EventLog.ts"
import { AddToGroceriesButton } from "../../groceries/components/AddToGroceriesButton.ts"
import { parseStepDurations } from "../../lib/stepDurations.ts"
import { cn, quantityFormatter } from "../../lib/utils.ts"
import {
  MealPlanDatePicker,
  MealPlanDatePickerTarget,
} from "../../mealPlan/components/MealPlanDatePicker.ts"
import {
  recipeDeleted,
  recipeIngredientScale,
  recipeRated,
} from "../../recipes/services/Events.ts"
import {
  convertIngredients,
  discardModifiedRecipe,
  newModifiedRecipe,
  saveModifiedRecipe,
} from "../../recipes/services/actions.ts"
import {
  exportRecipeAsHtml,
  exportRecipeAsYaml,
} from "../../recipes/services/export.ts"
import {
  checkedIngredients,
  recipeSelectedSteps,
  showOriginalRecipes,
} from "../../recipes/services/runtime.ts"
import { editRecipeHref } from "../../routes.ts"
import { TimerEvent } from "../../timers/services/Events.ts"

const run =
  <R>(context: Context.Context<R>) =>
  <E>(effect: Effect.Effect<unknown, E, R>) =>
    effect.pipe(
      Effect.provideContext(context),
      Effect.asVoid,
      Effect.catchCause(Effect.logWarning),
    )
/** Starts a timer for `durationMs` from now */
export class StartTimer extends Command.Service<StartTimer>()(
  "timers/StartTimer",
  { args: { label: Schema.String, durationMs: Schema.Finite } },
) {
  static readonly layer = this.toLayer(
    Effect.map(Effect.context<WriteServices>(), (context) =>
      Effect.fnUntraced(function* ({ label, durationMs }) {
        const now = yield* DateTime.now
        const duration = Duration.millis(durationMs)
        yield* run(context)(
          writeEvent(
            TimerEvent.set(
              Timer.insert.make({
                id: TimerId.make(generateUuidBytes()),
                label,
                duration,
                expiresAt: DateTime.addDuration(now, duration),
                pausedRemaining: null,
                createdAt: now,
                updatedAt: now,
              }),
            ),
          ),
        )
      }),
    ),
  )
}

const decodeRecipeId = Schema.decodeSync(RecipeIdFromString)
/** Runs an app write with the services captured when the Layer was built.
 * A failure is logged: the EventLog's errors are storage faults the page
 * can't recover from. */
const silentWrite =
  <Args, R>(f: (args: Args) => Effect.Effect<unknown, unknown, R>) =>
  (context: Context.Context<R>) =>
  (args: Args) =>
    f(args).pipe(
      Effect.provideContext(context),
      Effect.asVoid,
      Effect.catchCause(Effect.logWarning),
    )
const withContext = <R>() => Effect.context<R>()
type WriteServices = Effect.Services<ReturnType<typeof writeEvent>>
export class ToggleRecipeIngredient extends Command.Service<ToggleRecipeIngredient>()(
  "recipes/ToggleRecipeIngredient",
  { args: { id: Schema.String, ingredientId: Schema.String } },
) {
  static readonly layer = this.toLayer(({ id, ingredientId }) =>
    Effect.sync(() =>
      checkedIngredients.update((byRecipe) => {
        const current = byRecipe.get(id) ?? HashSet.empty<string>()
        const next = new Map(byRecipe)
        next.set(
          id,
          HashSet.has(current, ingredientId)
            ? HashSet.remove(current, ingredientId)
            : HashSet.add(current, ingredientId),
        )
        return next
      }),
    ),
  )
}
export class SelectRecipeStep extends Command.Service<SelectRecipeStep>()(
  "recipes/SelectRecipeStep",
  { args: { id: Schema.String, step: Schema.Int } },
) {
  static readonly layer = this.toLayer(({ id, step }) =>
    Effect.sync(() =>
      recipeSelectedSteps.update((steps) => new Map(steps).set(id, step)),
    ),
  )
}
/** Asks the AI to convert the ingredients; the result is kept as its edit */
export class ConvertIngredients extends Command.Service<ConvertIngredients>()(
  "recipes/ConvertIngredients",
  { args: { recipe: Recipe } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<Effect.Services<ReturnType<typeof convertIngredients>>>(),
      silentWrite(({ recipe }: { readonly recipe: Recipe }) =>
        convertIngredients(recipe),
      ),
    ),
  )
}
export class ToggleShowOriginalRecipe extends Command.Service<ToggleShowOriginalRecipe>()(
  "recipes/ToggleShowOriginalRecipe",
  { args: { id: Schema.String } },
) {
  static readonly layer = this.toLayer(({ id }) =>
    Effect.sync(() =>
      showOriginalRecipes.update((originals) =>
        HashSet.has(originals, id)
          ? HashSet.remove(originals, id)
          : HashSet.add(originals, id),
      ),
    ),
  )
}
/** Saves, saves as a new recipe, or discards the AI's edit */
export class ResolveModifiedRecipe extends Command.Service<ResolveModifiedRecipe>()(
  "recipes/ResolveModifiedRecipe",
  {
    args: {
      id: Schema.String,
      resolution: Schema.Literals(["save", "saveAsNew", "discard"]),
    },
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<
        | Effect.Services<ReturnType<typeof saveModifiedRecipe>>
        | Effect.Services<ReturnType<typeof newModifiedRecipe>>
        | Effect.Services<ReturnType<typeof discardModifiedRecipe>>
      >(),
      silentWrite(
        ({
          id,
          resolution,
        }: {
          readonly id: string
          readonly resolution: "save" | "saveAsNew" | "discard"
        }) =>
          resolution === "save"
            ? saveModifiedRecipe(id)
            : resolution === "saveAsNew"
              ? newModifiedRecipe(id)
              : discardModifiedRecipe(id),
      ),
    ),
  )
}
/** Scales the ingredients, kept with the recipe */
export class ScaleRecipe extends Command.Service<ScaleRecipe>()(
  "recipes/ScaleRecipe",
  { args: { id: Schema.String, scale: Schema.Finite } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<WriteServices>(),
      silentWrite(
        Effect.fnUntraced(function* ({
          id,
          scale,
        }: {
          readonly id: string
          readonly scale: number
        }) {
          yield* writeEvent(
            recipeIngredientScale(
              decodeRecipeId(id),
              scale,
              yield* DateTime.now,
            ),
          )
        }),
      ),
    ),
  )
}
/** Rates the recipe, or clears its rating with `null` */
export class RateRecipe extends Command.Service<RateRecipe>()(
  "recipes/RateRecipe",
  { args: { id: Schema.String, rating: Schema.NullOr(Schema.Int) } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<WriteServices>(),
      silentWrite(
        Effect.fnUntraced(function* ({
          id,
          rating,
        }: {
          readonly id: string
          readonly rating: number | null
        }) {
          yield* writeEvent(
            recipeRated(
              decodeRecipeId(id),
              rating === null ? null : Rating.make(rating),
              yield* DateTime.now,
            ),
          )
        }),
      ),
    ),
  )
}
/** Asks before removing the recipe, with the browser's confirm as the
 * reference did, then marks it deleted. Succeeds with whether it was. */
export class RemoveRecipe extends Command.Service<RemoveRecipe>()(
  "recipes/RemoveRecipe",
  { args: { id: Schema.String }, success: Schema.Boolean },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<WriteServices>(),
      (context) =>
        ({ id }) =>
          Effect.gen(function* () {
            const confirmed = yield* Effect.sync(() =>
              window.confirm("Are you sure you want to delete this recipe?"),
            )
            if (!confirmed) return false
            yield* writeEvent(
              recipeDeleted(decodeRecipeId(id), yield* DateTime.now),
            )
            return true
          }).pipe(
            Effect.provideContext(context),
            Effect.catchCause((cause) =>
              Effect.as(Effect.logWarning(cause), false),
            ),
          ),
    ),
  )
}
/** Shares the recipe as an HTML file, or downloads it as YAML */
export class ExportRecipe extends Command.Service<ExportRecipe>()(
  "recipes/ExportRecipe",
  { args: { recipe: Recipe, format: Schema.Literals(["html", "yaml"]) } },
) {
  static readonly layer = this.toLayer(({ recipe, format }) =>
    Effect.sync(() =>
      format === "html"
        ? exportRecipeAsHtml(recipe)
        : exportRecipeAsYaml(recipe),
    ),
  )
}

const StepRef = Html.ref("RecipeStep", "div")
const RatingStarRef = Html.ref("RecipeRatingStar", "button")

const storedRating = (recipe: Recipe | null): number =>
  recipe === null || recipe.rating === null ? 0 : Math.round(recipe.rating)

/**
 * The rating as shown, 0 for none: what was chosen here until the stored
 * rating moves on from the one it replaced, then the stored one
 */
const shownRating = (
  chosen: { readonly rating: number; readonly over: number } | null,
  recipe: Recipe | null,
): number => {
  const stored = storedRating(recipe)
  return chosen !== null && stored === chosen.over ? chosen.rating : stored
}

/** Remembers a choice over what's stored now, without losing an earlier one */
const chose = (
  chosen: { readonly rating: number; readonly over: number } | null,
  recipe: Recipe | null,
  rating: number,
) => {
  const stored = storedRating(recipe)
  return {
    rating,
    over: chosen !== null && stored === chosen.over ? chosen.over : stored,
  }
}

const OPTIONS_ANCHOR = "recipe-options-anchor"

const roundButton = "size-10 rounded-full bg-card text-foreground hover:bg-card"

const menuPopupClass =
  "z-50 min-w-[8rem] rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95"

const menuItemClass = (destructive = false) =>
  cn(
    "relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground",
    destructive &&
      "text-destructive data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive [&_svg]:text-destructive!",
  )

const optionItems = [
  { value: "edit", label: "Edit" },
  { value: "meal-plan", label: "Add to meal plan" },
  { value: "export-yaml", label: "Export YAML" },
  { value: "export-html", label: "Export HTML" },
  { value: "remove", label: "Remove" },
]

const modifiedItems = [
  { value: "save-as-new", label: "Save as new recipe" },
  { value: "discard", label: "Discard edits" },
]

// A whole number, a decimal or a fraction such as 1/2; empty is 1
const parseScale = (text: string): Option.Option<number> => {
  const parts = text.split("/")
  if (parts.length > 2) return Option.none()
  if (parts.length === 2) {
    return Option.flatMap(
      Option.all([
        BigDecimal.fromString(parts[0]!.trim()),
        BigDecimal.fromString(parts[1]!.trim()),
      ]),
      ([numerator, denominator]) =>
        Option.map(
          BigDecimal.divide(numerator, denominator),
          BigDecimal.toNumberUnsafe,
        ),
    )
  }
  if (parts[0]!.trim() === "") return Option.some(1)
  return Option.map(
    BigDecimal.fromString(parts[0]!.trim()),
    BigDecimal.toNumberUnsafe,
  )
}

export const RecipePageProps = Schema.Struct({ id: Schema.String })

export const RecipePageModel = Schema.Struct({
  optionsOpen: Schema.Boolean,
  datePickerOpen: Schema.Boolean,
  ingredientOptionsOpen: Schema.Boolean,
  modifiedMenuOpen: Schema.Boolean,
  /** The scale field's text while the ingredient options are open */
  scaleText: Schema.String,
  /** The star under the pointer, previewed before it's pressed */
  hoveredRating: Schema.NullOr(Schema.Int),
  // The rating last chosen here and the stored one it replaced, so the row
  // shows the choice at once and the stored rating once it has changed;
  // 0 is no rating
  chosenRating: Schema.NullOr(
    Schema.Struct({ rating: Schema.Int, over: Schema.Int }),
  ),
  /** The photo that has loaded, so it fades in, and one that failed to */
  loadedImage: Schema.NullOr(Schema.String),
  failedImage: Schema.NullOr(Schema.String),
})

const StepKey = Schema.Literals(["previous", "next"])

export const RecipePageMessage = UiSchema.TaggedEnum({
  ClickedBack: {},
  LoadedImage: { src: Schema.String },
  FailedImage: { src: Schema.String },
  RequestedOpenOptions: {},
  RequestedCloseOptions: {},
  PickedOption: { value: Schema.String },
  RequestedCloseDatePicker: {},
  CompletedRemove: { removed: Schema.Boolean },
  RequestedOpenIngredientOptions: {},
  RequestedCloseIngredientOptions: {},
  ChangedScale: { value: Schema.String },
  PressedScaleEnter: {},
  ClickedConvert: {},
  ToggledIngredient: { ingredientId: Schema.String },
  ClickedStep: { index: Schema.Int },
  PressedStepKey: { key: StepKey },
  ClickedDuration: { durationMs: Schema.Finite, label: Schema.String },
  PressedRating: { rating: Schema.Int },
  KeyedRating: { rating: Schema.Int },
  HoveredRating: { rating: Schema.NullOr(Schema.Int) },
  ClickedToggleOriginal: {},
  ClickedSaveEdits: {},
  RequestedOpenModifiedMenu: {},
  RequestedCloseModifiedMenu: {},
  PickedModifiedMenuItem: { value: Schema.String },
})
const Message = RecipePageMessage

// Whether focus is on something that handles the arrows and Space itself. The
// key's payload has no target, and a keydown's target is the focused element,
// so this reads it as the key goes down.
const focusHandlesKeys = () =>
  document.activeElement?.closest(
    "input, textarea, select, button, a[href], [contenteditable], [role=menu], [role=dialog], dialog",
  ) != null

export const RecipePageNoDeps = Html.component({
  name: "RecipePage",
  props: RecipePageProps,
  model: RecipePageModel,
  message: RecipePageMessage,
  queries: {
    recipe: {
      query: GetRecipeForDisplay,
      args: ({ props }) => ({ id: props.id }),
      restore: false,
    },
    checked: {
      query: RecipeCheckedIngredients,
      args: ({ props }) => ({ id: props.id }),
      restore: false,
    },
    step: {
      query: RecipeSelectedStep,
      args: ({ props }) => ({ id: props.id }),
      restore: false,
    },
    canConvert: {
      query: CanConvertIngredients,
      args: () => ({}),
      restore: false,
    },
    // Keeps the screen awake while the recipe is open
    wakeLock: { query: ScreenWakeLock, args: () => ({}), restore: false },
  },
  restore: false,
}).make({
  init: () => ({
    optionsOpen: false,
    datePickerOpen: false,
    ingredientOptionsOpen: false,
    modifiedMenuOpen: false,
    scaleText: "1",
    hoveredRating: null,
    chosenRating: null,
    loadedImage: null,
    failedImage: null,
  }),
  update: {
    LoadedImage: ($, { src }) => $.evolve({ loadedImage: src }),
    FailedImage: ($, { src }) => $.evolve({ failedImage: src }),
    ClickedBack: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    RequestedOpenOptions: ($) => $.evolve({ optionsOpen: true }),
    RequestedCloseOptions: ($) => $.evolve({ optionsOpen: false }),
    PickedOption: ($, { value }) => {
      const closed = $.evolve({ optionsOpen: false })
      const recipe = currentRecipe($.queries.recipe)
      if (recipe === null) return closed
      switch (value) {
        case "meal-plan":
          return $.evolve({ optionsOpen: false, datePickerOpen: true })
        case "export-yaml":
        case "export-html":
          return closed.run(
            ExportRecipe.make({
              recipe,
              format: value === "export-yaml" ? "yaml" : "html",
            }),
          )
        case "remove":
          return closed.run(
            RemoveRecipe.make({ id: $.props.id }).pipe(
              Command.map((removed) => Message.CompletedRemove({ removed })),
            ),
          )
        default:
          // "edit" is a link the Router follows
          return closed
      }
    },
    RequestedCloseDatePicker: ($) => $.evolve({ datePickerOpen: false }),
    CompletedRemove: ($, { removed }) =>
      // Back only once the removal is written, as leaving the page stops
      // its Commands
      removed ? $.run(Router.Back.make({}).pipe(Command.asNoop)) : $.model,
    RequestedOpenIngredientOptions: ($) => {
      const recipe = currentRecipe($.queries.recipe)
      return $.evolve({
        ingredientOptionsOpen: true,
        scaleText:
          recipe === null
            ? "1"
            : quantityFormatter.format(recipe.ingredientScale),
      })
    },
    RequestedCloseIngredientOptions: ($) =>
      $.evolve({ ingredientOptionsOpen: false }),
    ChangedScale: ($, { value }) => $.evolve({ scaleText: value }),
    PressedScaleEnter: ($) => {
      const closed = $.evolve({ ingredientOptionsOpen: false })
      return Option.match(parseScale($.model.scaleText), {
        onNone: () => closed,
        onSome: (scale) =>
          closed.run(ScaleRecipe.make({ id: $.props.id, scale })),
      })
    },
    ClickedConvert: ($) => {
      const recipe = currentRecipe($.queries.recipe)
      const closed = $.evolve({ ingredientOptionsOpen: false })
      return recipe === null
        ? closed
        : closed.run(ConvertIngredients.make({ recipe }))
    },
    ToggledIngredient: ($, { ingredientId }) =>
      $.run(ToggleRecipeIngredient.make({ id: $.props.id, ingredientId })),
    ClickedStep: ($, { index }) =>
      $.run(SelectRecipeStep.make({ id: $.props.id, step: index })),
    PressedStepKey: ($, { key }) => {
      const recipe = currentRecipe($.queries.recipe)
      if (recipe === null || recipe.steps.length === 0) return $.model
      const current = AsyncResult.isSuccess($.queries.step)
        ? $.queries.step.value
        : 0
      const next =
        key === "previous"
          ? Math.max(current - 1, 0)
          : Math.min(current + 1, recipe.steps.length - 1)
      return $.run(SelectRecipeStep.make({ id: $.props.id, step: next })).run(
        HtmlCommand.scrollIntoView(StepRef.at(next), () => undefined, {
          behavior: "smooth",
          block: "center",
        }).pipe(Command.asNoop),
      )
    },
    ClickedDuration: ($, { durationMs, label }) =>
      $.run(StartTimer.make({ durationMs, label })),
    PressedRating: ($, { rating }) => {
      const recipe = currentRecipe($.queries.recipe)
      // Pressing the chosen star clears the rating
      const next =
        rating === shownRating($.model.chosenRating, recipe) ? 0 : rating
      return $.evolve({
        hoveredRating: null,
        chosenRating: chose($.model.chosenRating, recipe, next),
      }).run(
        RateRecipe.make({ id: $.props.id, rating: next === 0 ? null : next }),
      )
    },
    // A key chooses a star and never clears one; focus follows it
    KeyedRating: ($, { rating }) =>
      $.evolve({
        hoveredRating: null,
        chosenRating: chose(
          $.model.chosenRating,
          currentRecipe($.queries.recipe),
          rating,
        ),
      }).run(
        RateRecipe.make({ id: $.props.id, rating }),
        HtmlCommand.focus(RatingStarRef.at(rating), () => Component.noop),
      ),
    HoveredRating: ($, { rating }) => $.evolve({ hoveredRating: rating }),
    ClickedToggleOriginal: ($) =>
      $.run(ToggleShowOriginalRecipe.make({ id: $.props.id })),
    ClickedSaveEdits: ($) =>
      $.run(ResolveModifiedRecipe.make({ id: $.props.id, resolution: "save" })),
    RequestedOpenModifiedMenu: ($) => $.evolve({ modifiedMenuOpen: true }),
    RequestedCloseModifiedMenu: ($) => $.evolve({ modifiedMenuOpen: false }),
    PickedModifiedMenuItem: ($, { value }) =>
      $.evolve({ modifiedMenuOpen: false }).run(
        ResolveModifiedRecipe.make({
          id: $.props.id,
          resolution: value === "discard" ? "discard" : "saveAsNew",
        }),
      ),
  },
  head: ({ queries }) => {
    const recipe = currentRecipe(queries.recipe)
    return [Head.title(recipe === null ? "Recipe" : recipe.title)]
  },
  subscriptions: ({ queries }) => [
    // Arrows and Space move between steps while reading. They stay out of
    // the way of anything that handles keys itself: a focused button (Space
    // clicks it), a field, a link, an open menu or dialog, and keys something
    // on the page already handled
    currentRecipe(queries.recipe) !== null &&
      HtmlSubscription.onDocument(
        "keydown",
        ({ key, editable, modal, defaultPrevented, ctrl, meta, alt }) =>
          editable ||
          modal ||
          defaultPrevented ||
          ctrl ||
          meta ||
          alt ||
          focusHandlesKeys()
            ? undefined
            : key === "ArrowUp"
              ? Message.PressedStepKey({ key: "previous" })
              : key === "ArrowDown" || key === " "
                ? Message.PressedStepKey({ key: "next" })
                : undefined,
        { preventDefault: true },
      ),
  ],
  view: (h, model) => {
    const result = h.queries.recipe
    if (!AsyncResult.isSuccess(result)) return h.div.class("pb-content")
    const found = result.value
    if (found === null) {
      return h.div
        .class("p-4 text-center text-gray-600")
        .children(
          h.h2.children("Recipe Not Found"),
          h.p.children(
            "The recipe you are looking for does not exist or has been removed.",
          ),
        )
    }
    const recipe = found.resolved
    const checked = new Set(
      AsyncResult.isSuccess(h.queries.checked) ? h.queries.checked.value : [],
    )
    const currentStep = AsyncResult.isSuccess(h.queries.step)
      ? h.queries.step.value
      : 0
    const canConvert =
      AsyncResult.isSuccess(h.queries.canConvert) && h.queries.canConvert.value
    const ingredients = recipe.ingredientsDisplay

    const options = Menu(h, {
      key: "options",
      props: {
        open: model.optionsOpen,
        items: optionItems,
        align: "end",
      },
      onEmit: {
        RequestedOpen: () => Message.RequestedOpenOptions(),
        RequestedClose: () => Message.RequestedCloseOptions(),
        Picked: ({ value }) => Message.PickedOption({ value }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      view: (menu) =>
        h.span
          .attr("id", OPTIONS_ANCHOR)
          .class("flex")
          .children(
            menu
              .trigger({ element: h.button })
              .attr("type", "button")
              .attr("aria-label", "Recipe options")
              .class(buttonClass({ variant: "ghost", size: "sm" }, roundButton))
              .children(Icon(h, EllipsisVertical, { class: "w-4 h-4" })),
            menu
              .positioner(h.div)
              .class("z-50")
              .children(
                menu
                  .popup(h.div)
                  .class(menuPopupClass)
                  .children(
                    menu
                      .linkItem({ element: h.a, value: "edit" })
                      .attr("href", editRecipeHref(recipe.idString))
                      .class(menuItemClass())
                      .children(Icon(h, SquarePen), "Edit"),
                    menu
                      .item({ element: h.div, value: "meal-plan" })
                      .class(menuItemClass())
                      .children(Icon(h, Calendar), "Add to meal plan"),
                    menu
                      .item({ element: h.div, value: "export-yaml" })
                      .class(menuItemClass())
                      .children(Icon(h, Share), "Export YAML"),
                    menu
                      .item({ element: h.div, value: "export-html" })
                      .class(menuItemClass())
                      .children(Icon(h, Share), "Export HTML"),
                    menu
                      .item({ element: h.div, value: "remove" })
                      .class(menuItemClass(true))
                      .children(Icon(h, Trash), "Remove"),
                  ),
              ),
          ),
    })

    const datePicker = MealPlanDatePicker(h, {
      key: "meal-plan",
      props: {
        target: MealPlanDatePickerTarget.New({ recipeId: recipe.idString }),
        open: model.datePickerOpen,
        anchor: OPTIONS_ANCHOR,
        align: "end",
      },
      onEmit: {
        Picked: () => Message.RequestedCloseDatePicker(),
        RequestedClose: () => Message.RequestedCloseDatePicker(),
      },
    })

    const header = h.header.class("relative md:page-wide md:pt-4").children(
      h.div
        .class(
          "relative md:rounded-2xl",
          // the photo never takes more than 45% of a short desktop window,
          // and is clipped so its fade-in scale can't widen the page
          recipe.imageUrl !== null &&
            "aspect-[4/3] md:aspect-auto md:h-[min(420px,45vh)] bg-muted overflow-hidden",
        )
        .children(
          recipe.imageUrl !== null &&
            h.div
              .key("photo-placeholder")
              .class(
                "absolute inset-0 flex items-center justify-center bg-muted text-muted-foreground",
              )
              .children(
                Icon(h, ChefHat, {
                  class: "size-[18%] md:size-[10%] opacity-30",
                }),
              ),
          recipe.imageUrl !== null &&
            model.failedImage !== recipe.imageUrl &&
            h.img
              .key(recipe.imageUrl)
              .attrs({
                src: recipe.imageUrl,
                alt: "",
                "data-loaded": String(model.loadedImage === recipe.imageUrl),
              })
              .class(
                "absolute inset-0 h-full w-full object-cover opacity-0 data-[loaded=true]:opacity-100 motion-safe:duration-700 ease-out-quart motion-safe:transition-[opacity,scale] motion-safe:data-[loaded=false]:scale-[1.04]",
              )
              .on("load", Message.LoadedImage({ src: recipe.imageUrl }))
              .on("error", Message.FailedImage({ src: recipe.imageUrl })),
          h.div
            .class("relative flex items-center justify-between p-3")
            .children(
              h.button
                .attr("type", "button")
                .attr("aria-label", "Back")
                .class(
                  buttonClass({ variant: "ghost", size: "sm" }, roundButton),
                )
                .on("click", Message.ClickedBack())
                .children(Icon(h, ArrowLeft, { class: "w-5 h-5" })),
              h.div
                .class("flex items-center gap-1")
                .children(options, datePicker),
            ),
        ),
      h.h1
        .class(
          "px-4 pt-5 md:px-0 md:pt-8 font-display text-[30px] md:text-[42px] font-medium leading-[1.1] tracking-tight text-balance md:max-w-[24ch]",
        )
        .children(recipe.title),
    )

    const fact = (label: string, value: string) =>
      h.span.children(
        label + " ",
        h.span
          .class("font-medium text-foreground tabular-nums")
          .children(value),
      )

    const shown = shownRating(model.chosenRating, recipe)
    const rating = shown === 0 ? null : shown
    const filledStars = model.hoveredRating ?? shown
    // Rated in place: a press on a star saves it, a press on the chosen star
    // clears it, and the arrow keys, Home and End choose one. The stars sit edge to edge, so a tap between two still
    // lands on one, and reach above and below the row without pushing it
    // apart
    const ratingRow = h.div
      .attrs({ role: "radiogroup", "aria-label": "Rating" })
      .class("flex items-center -ml-0.5 gap-0 pointer-coarse:-ml-1.25")
      .on("mouseleave", Message.HoveredRating({ rating: null }))
      .children(
        [1, 2, 3, 4, 5].map((i) =>
          h.button
            .key(String(i))
            .attrs({
              type: "button",
              role: "radio",
              "aria-checked": rating === i ? "true" : "false",
              "aria-label": i + " of 5",
              tabindex: (rating ?? 1) === i ? "0" : "-1",
              "data-active": i <= filledStars ? "true" : "false",
            })
            .class(
              "rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              "-my-1.5 flex h-9 w-5 -translate-y-px items-center justify-center p-0 pointer-coarse:w-[26px] md:translate-y-0 text-muted-foreground transition-[color,scale] duration-150 motion-safe:active:scale-90 data-[active=true]:text-primary",
            )
            .ref(RatingStarRef.at(i))
            .on("click", Message.PressedRating({ rating: i }))
            .on("mouseenter", Message.HoveredRating({ rating: i }))
            .on(
              "keydown",
              ({ key }) =>
                // as in any radio group, Right and Down go to the next star
                key === "ArrowRight" || key === "ArrowDown"
                  ? Message.KeyedRating({
                      rating: Math.min(5, (rating ?? 0) + 1),
                    })
                  : key === "ArrowLeft" || key === "ArrowUp"
                    ? Message.KeyedRating({
                        rating: Math.max(1, (rating ?? 2) - 1),
                      })
                    : key === "Home"
                      ? Message.KeyedRating({ rating: 1 })
                      : key === "End"
                        ? Message.KeyedRating({ rating: 5 })
                        : undefined,
              { preventDefault: true },
            )
            .children(
              Icon(h, Star, {
                class: cn(
                  "size-[17px] transition-colors duration-200 cursor-pointer",
                  i <= filledStars && "fill-current",
                ),
              }),
            ),
        ),
      )

    // The facts row always shows: the rating lives here and can be set on a
    // recipe that has nothing else to say
    const facts = h.div.class("px-4 pt-3 md:page-wide md:pt-4").children(
      h.div
        .class(
          "flex flex-wrap items-center gap-x-5 gap-y-1 text-[15px] md:text-[16px] text-muted-foreground",
        )
        .children(
          recipe.prepTime !== null &&
            fact("Prep", Duration.format(recipe.prepTime)),
          recipe.cookingTime !== null &&
            fact("Cook", Duration.format(recipe.cookingTime)),
          recipe.servings !== null &&
            fact("Serves", String(recipe.servingsDisplay)),
          recipe.sourceUrl !== null
            ? h.a
                .attrs({
                  href: recipe.sourceUrl,
                  target: "_blank",
                  rel: "noopener noreferrer",
                })
                .class("flex items-center gap-1")
                .children(
                  Icon(h, LinkIcon, { class: "size-4" }),
                  h.span
                    .class(
                      "text-primary underline underline-offset-4 decoration-primary/30",
                    )
                    .children(recipe.sourceName ?? "Source"),
                )
            : recipe.sourceName !== null &&
                h.span.children(
                  "Source ",
                  h.span
                    .class("font-medium text-foreground")
                    .children(recipe.sourceName),
                ),
          ratingRow,
        ),
    )

    // The assistant's edit, kept beside the recipe until it's saved or
    // discarded, on the same warm tint as the current step
    const showOriginal = found.showOriginal
    const modifiedBanner =
      found.isModified &&
      h.div.class("px-4 pt-4 md:page-wide md:pt-5").children(
        h.div
          .attr("role", "status")
          .class(
            "flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-primary/15 bg-primary-muted py-2 pl-3.5 pr-2 motion-safe:animate-rise-in",
          )
          .children(
            Icon(h, PencilLine, { class: "size-4 shrink-0 text-primary" }),
            h.p
              .class("flex-1 min-w-[14ch] text-[15px] leading-snug")
              .children(
                h.span
                  .class("font-medium")
                  .children(
                    showOriginal
                      ? "Showing the original recipe"
                      : "Showing the assistant's edits",
                  ),
                h.span
                  .class("block text-muted-foreground md:inline")
                  .children(
                    h.span
                      .attr("aria-hidden", "true")
                      .class("hidden md:inline md:mx-1.5")
                      .children("·"),
                    showOriginal ? "Edits not saved yet" : "Not saved yet",
                  ),
              ),
            h.div.class("ml-auto flex items-center gap-1").children(
              h.button
                .attrs({
                  type: "button",
                  "aria-pressed": showOriginal ? "true" : "false",
                })
                .class(
                  buttonClass(
                    { variant: "ghost", size: "sm" },
                    "hover:bg-primary/10 active:bg-primary/10",
                  ),
                )
                .on("click", Message.ClickedToggleOriginal())
                .children(showOriginal ? "Show edits" : "Show original"),
              h.button
                .attr("type", "button")
                .class(buttonClass({ size: "sm" }))
                .on("click", Message.ClickedSaveEdits())
                .children("Save"),
              Menu(h, {
                key: "modified",
                props: {
                  open: model.modifiedMenuOpen,
                  items: modifiedItems,
                  align: "end",
                },
                onEmit: {
                  RequestedOpen: () => Message.RequestedOpenModifiedMenu(),
                  RequestedClose: () => Message.RequestedCloseModifiedMenu(),
                  Picked: ({ value }) =>
                    Message.PickedModifiedMenuItem({ value }),
                  Highlighted: () => undefined,
                  RequestedQuery: () => undefined,
                  Settled: () => undefined,
                },
                view: (menu) =>
                  h.span.class("flex").children(
                    menu
                      .trigger({ element: h.button })
                      .attr("type", "button")
                      .attr("aria-label", "More actions")
                      .class(
                        buttonClass(
                          { variant: "ghost", size: "sm" },
                          "px-2 hover:bg-primary/10 active:bg-primary/10",
                        ),
                      )
                      .children(Icon(h, Ellipsis)),
                    menu
                      .positioner(h.div)
                      .class("z-50")
                      .children(
                        menu
                          .popup(h.div)
                          .class(menuPopupClass)
                          .children(
                            menu
                              .item({ element: h.div, value: "save-as-new" })
                              .class(menuItemClass())
                              .children(Icon(h, Plus), "Save as new recipe"),
                            menu
                              .item({ element: h.div, value: "discard" })
                              .class(menuItemClass())
                              .children(Icon(h, Trash), "Discard edits"),
                          ),
                      ),
                  ),
              }),
            ),
          ),
      )

    const ingredientOptions = Popover(h, {
      key: "ingredient-options",
      props: { open: model.ingredientOptionsOpen, align: "start" },
      onEmit: {
        RequestedOpen: () => Message.RequestedOpenIngredientOptions(),
        RequestedClose: () => Message.RequestedCloseIngredientOptions(),
        Settled: () => undefined,
      },
      view: (popover) =>
        h.span.class("contents").children(
          popover
            .trigger({ element: h.button })
            .attr("type", "button")
            .attr("aria-label", "Ingredient options")
            .class(
              buttonClass(
                { variant: "ghost", size: "sm" },
                "p-2 hover:bg-border active:bg-border",
              ),
            )
            .children(Icon(h, EllipsisVertical)),
          popover.portal(h.dialog)?.children(
            popover
              .positioner(h.div)
              .class("z-50")
              .children(
                popover
                  .popup(h.div)
                  .class(menuPopupClass)
                  .children(
                    h.label
                      .class("flex items-center gap-2 px-2 py-1 text-sm")
                      .children(
                        Icon(h, SlidersHorizontal, {
                          class: "text-muted-foreground size-4",
                        }),
                        "Scale",
                        h.input
                          .attrs({ type: "text", inputmode: "decimal" })
                          .value(model.scaleText)
                          .class(inputClass("w-14"))
                          .on("input", ({ value }) =>
                            Message.ChangedScale({ value }),
                          )
                          .on(
                            "keydown",
                            ({ key }) =>
                              key === "Enter"
                                ? Message.PressedScaleEnter()
                                : undefined,
                            { preventDefault: true },
                          ),
                      ),
                    canConvert &&
                      h.button
                        .attr("type", "button")
                        .class(
                          menuItemClass(),
                          "w-full hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent",
                        )
                        .on("click", Message.ClickedConvert())
                        .children(Icon(h, ArrowLeftRight), "Convert"),
                  ),
              ),
          ) ?? null,
        ),
    })

    const ingredientsColumn = h.div
      .class("flex-1 px-4 md:px-0 md:flex-none md:w-[20rem] lg:w-[24rem]")
      .children(
        h.div.class("flex items-center mb-2").children(
          h.h2
            .class("font-display text-[22px] font-medium tracking-tight")
            .children(
              "Ingredients",
              recipe.ingredientScale !== 1 &&
                h.span
                  .class("text-sm text-muted-foreground ml-2")
                  .children("(scaled)"),
            ),
          h.div.class("flex-1"),
          h.div.children(
            AddToGroceriesButton(h, {
              key: "groceries",
              props: { recipes: [recipe] },
            }),
            ingredientOptions,
          ),
        ),
        h.div.class("space-y-6").children(
          ingredients.map((group, groupIndex) =>
            h.div.key(String(groupIndex)).children(
              ingredients.length > 1 &&
                h.h3.class("font-medium mb-3 text-base").children(group.name),
              h.div
                .class("divide-y divide-border border-y border-border")
                .children(
                  group.ingredients.map((ingredient, ingredientIndex) => {
                    const ingredientId = ingredient.id(
                      groupIndex,
                      ingredientIndex,
                    )
                    const isChecked = checked.has(ingredientId)
                    const quantity = ingredient.quantityWithUnit
                    return h.div
                      .key(String(ingredientIndex))
                      .class(
                        "flex items-start gap-3 py-2.5 active:bg-muted transition-colors cursor-default",
                      )
                      .on("click", Message.ToggledIngredient({ ingredientId }))
                      .children(
                        h.button
                          .attrs({
                            type: "button",
                            role: "checkbox",
                            "aria-checked": isChecked ? "true" : "false",
                            "aria-label": ingredient.name,
                            "data-checked": isChecked ? "" : undefined,
                            "data-unchecked": isChecked ? undefined : "",
                          })
                          .class(
                            checkboxClass(
                              "mt-[0.2em] size-[18px] rounded-full",
                            ),
                          )
                          .on(
                            "click",
                            Message.ToggledIngredient({ ingredientId }),
                          )
                          .children(
                            isChecked &&
                              h.span
                                .class(
                                  "flex items-center justify-center text-current motion-safe:animate-tick-pop",
                                )
                                .children(
                                  h.svg
                                    .attrs({
                                      viewBox: "0 0 24 24",
                                      fill: "none",
                                      stroke: "currentColor",
                                      "stroke-width": "3",
                                      "stroke-linecap": "round",
                                      "stroke-linejoin": "round",
                                      "aria-hidden": "true",
                                    })
                                    .class("size-3.5")
                                    .children(
                                      h.path.attr("d", "M20 6 9 17l-5-5"),
                                    ),
                                ),
                          ),
                        h.div
                          .class(
                            "flex-1 transition-colors duration-300",
                            isChecked && "text-muted-foreground",
                          )
                          .children(
                            h.span.children(
                              quantity === null
                                ? ingredient.name
                                : quantity + " " + ingredient.name,
                            ),
                          ),
                      )
                  }),
                ),
            ),
          ),
        ),
      )

    const stepText = (text: string, stepIndex: number) =>
      parseStepDurations(text).map((segment, segmentIndex) => {
        if (segment.type === "text") {
          return h.span.key("text-" + segmentIndex).children(segment.text)
        }
        const durationLabel = segment.text.trim()
        const label =
          recipe.title + " · Step " + (stepIndex + 1) + ": " + durationLabel
        const start = Message.ClickedDuration({
          durationMs: segment.durationMs,
          label,
        })
        return h.button
          .key("duration-" + segmentIndex)
          .attrs({
            type: "button",
            "aria-label": "Start timer for " + durationLabel,
          })
          .class(
            "text-primary underline decoration-primary/50 underline-offset-4 transition-colors hover:text-primary/90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-sm cursor-pointer",
          )
          .on("click", start)
          .on(
            "keydown",
            ({ key }) => (key === "Enter" || key === " " ? start : undefined),
            { preventDefault: true },
          )
          .children(segment.text)
      })

    const method = h.div
      .class(
        "flex-2 px-2 md:px-0 md:-ml-2 md:flex-1 md:min-w-0 md:max-w-[64ch]",
      )
      .children(
        recipe.steps.length > 0 &&
          h.h2
            .class(
              "px-2 mb-2 font-display text-[22px] font-medium tracking-tight",
            )
            .children("Method"),
        h.div.class("space-y-0.5").children(
          recipe.steps.map((step, stepIndex) => {
            const current = currentStep === stepIndex
            return h.div
              .key(String(stepIndex))
              .ref(StepRef.at(stepIndex))
              .attr("aria-current", current ? "step" : undefined)
              .class(
                "rounded-xl px-2 py-2.5 transition-colors",
                current ? "bg-primary-muted" : "active:bg-muted",
              )
              .on("click", Message.ClickedStep({ index: stepIndex }))
              .children(
                h.div
                  .class("flex items-start gap-3")
                  .children(
                    h.div
                      .class(
                        "shrink-0 w-8 font-display text-[28px] leading-[1] font-medium tabular-nums text-center transition-[color,scale] duration-300 ease-spring",
                        current
                          ? "text-primary motion-safe:scale-110"
                          : "text-muted-foreground/60",
                      )
                      .children(String(stepIndex + 1)),
                    h.div
                      .class("flex-1 flex flex-col gap-2")
                      .children(
                        h.p
                          .class("text-[17px] leading-relaxed")
                          .children(stepText(step.text, stepIndex)),
                        step.tips.length > 0 &&
                          h.div
                            .class("space-y-1")
                            .children(
                              step.tips.map((tip, tipIndex) =>
                                h.div
                                  .key(String(tipIndex))
                                  .class("flex items-start gap-2")
                                  .children(
                                    h.span
                                      .class("text-primary text-sm")
                                      .children("💡"),
                                    h.p
                                      .class(
                                        "text-sm text-muted-foreground italic",
                                      )
                                      .children(tip),
                                  ),
                              ),
                            ),
                      ),
                  ),
              )
          }),
        ),
      )

    return h.div
      .class("pb-content")
      .children(
        header,
        facts,
        modifiedBanner,
        h.div
          .class(
            "flex flex-col md:items-start gap-6 md:gap-12 lg:gap-16 mt-6 md:mt-10 md:flex-row md:page-wide",
          )
          .children(ingredientsColumn, method),
      )
  },
})

function currentRecipe(
  result: AsyncResult.AsyncResult<
    { readonly resolved: Recipe } | null,
    unknown
  >,
): Recipe | null {
  return AsyncResult.isSuccess(result) && result.value !== null
    ? result.value.resolved
    : null
}

export const RecipePage = RecipePageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetRecipeForDisplay.layer,
      RecipeCheckedIngredients.layer,
      RecipeSelectedStep.layer,
      CanConvertIngredients.layer,
      ScreenWakeLock.layer,
      ToggleRecipeIngredient.layer,
      SelectRecipeStep.layer,
      ConvertIngredients.layer,
      ToggleShowOriginalRecipe.layer,
      ResolveModifiedRecipe.layer,
      ScaleRecipe.layer,
      RateRecipe.layer,
      RemoveRecipe.layer,
      ExportRecipe.layer,
      StartTimer.layer,
      Router.Back.layer,
    ),
  ),
)
