import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import { Recipe, Unit } from "#domain/Recipe"
import {
  RecipeCreate,
  RecipeFormSchema,
  RecipeInsert,
} from "#domain/RecipeForm"
import { Mount, UiSchema, type View } from "@effect/ui"
import { Select } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import type { IconNode } from "lucide"
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Lightbulb,
  Plus,
  Star,
  Trash,
  X,
} from "lucide"
import {
  FormItem,
  FormLabel,
  NumberField,
  TextAreaField,
  TextField,
  TextInput,
  fieldPath,
  invalidPaths,
} from "../../lib/Form.ts"
import { cn } from "../../lib/utils.ts"
import { toast } from "../../toasts/services/toast.ts"

// -----------------------------------------------------------------------------
// The draft
// -----------------------------------------------------------------------------

// What the inputs hold, as typed: every value is a string, and
// `RecipeFormSchema` decodes it into a recipe on submit.
export const IngredientDraft = Schema.Struct({
  name: Schema.String,
  quantity: Schema.String,
  unit: Schema.String,
})
export type IngredientDraft = typeof IngredientDraft.Type

export const IngredientGroupDraft = Schema.Struct({
  name: Schema.String,
  ingredients: Schema.Array(IngredientDraft),
})
export type IngredientGroupDraft = typeof IngredientGroupDraft.Type

export const StepDraft = Schema.Struct({
  text: Schema.String,
  tips: Schema.Array(Schema.String),
})
export type StepDraft = typeof StepDraft.Type

export const RecipeFormDraft = Schema.Struct({
  title: Schema.String,
  imageUrl: Schema.String,
  prepTime: Schema.String,
  cookingTime: Schema.String,
  servings: Schema.String,
  ingredients: Schema.Array(IngredientGroupDraft),
  steps: Schema.Array(StepDraft),
  rating: Schema.String,
  sourceName: Schema.String,
  sourceUrl: Schema.String,
})
export type RecipeFormDraft = typeof RecipeFormDraft.Type

const emptyIngredient: IngredientDraft = { name: "", quantity: "", unit: "" }

const emptyGroup: IngredientGroupDraft = {
  name: "",
  ingredients: [emptyIngredient, emptyIngredient, emptyIngredient],
}

const emptyStep: StepDraft = { text: "", tips: [] }

export const emptyRecipeDraft: RecipeFormDraft = {
  title: "",
  imageUrl: "",
  prepTime: "",
  cookingTime: "",
  servings: "",
  ingredients: [emptyGroup],
  steps: [emptyStep],
  rating: "",
  sourceName: "",
  sourceUrl: "",
}

const text = (value: string | number | null | undefined): string =>
  value === null || value === undefined ? "" : String(value)

/** A saved recipe as the form shows it */
export const draftFromRecipe = (recipe: Recipe): RecipeFormDraft => {
  const encoded = Schema.encodeSync(RecipeCreate)(recipe)
  return {
    title: encoded.title,
    imageUrl: encoded.imageUrl,
    prepTime: text(encoded.prepTime),
    cookingTime: text(encoded.cookingTime),
    servings: text(encoded.servings),
    ingredients: encoded.ingredients.map((group) => ({
      name: group.name,
      ingredients: group.ingredients.map((ingredient) => ({
        name: ingredient.name,
        quantity: text(ingredient.quantity),
        unit: text(ingredient.unit),
      })),
    })),
    steps: encoded.steps.map((step) => ({
      text: step.text,
      tips: step.tips,
    })),
    rating: text(encoded.rating),
    sourceName: encoded.sourceName,
    sourceUrl: encoded.sourceUrl,
  }
}

/** The fields of a draft that don't decode, by path */
export const invalidDraftPaths = (draft: RecipeFormDraft) =>
  invalidPaths(RecipeFormSchema, draft)

/**
 * The form element id, for the edit screen's save button.
 */
export const recipeFormId = "recipe-form"

// -----------------------------------------------------------------------------
// The form
// -----------------------------------------------------------------------------

const TextFieldName = Schema.Literals([
  "title",
  "imageUrl",
  "prepTime",
  "cookingTime",
  "servings",
  "sourceName",
  "sourceUrl",
])
type TextFieldName = typeof TextFieldName.Type

const IngredientFieldName = Schema.Literals(["name", "quantity", "unit"])
type IngredientFieldName = typeof IngredientFieldName.Type

export const RecipeFormMessage = UiSchema.TaggedEnum({
  UpdatedField: { name: TextFieldName, value: Schema.String },
  UpdatedGroupName: { group: Schema.Finite, value: Schema.String },
  UpdatedIngredient: {
    group: Schema.Finite,
    index: Schema.Finite,
    name: IngredientFieldName,
    value: Schema.String,
  },
  ClickedAddGroup: {},
  ClickedRemoveGroup: { group: Schema.Finite },
  ClickedAddIngredient: { group: Schema.Finite },
  ClickedRemoveIngredient: { group: Schema.Finite, index: Schema.Finite },
  RequestedOpenUnit: { group: Schema.Finite, index: Schema.Finite },
  RequestedCloseUnit: {},
  UpdatedStepText: { step: Schema.Finite, value: Schema.String },
  ClickedAddStep: {},
  ClickedRemoveStep: { step: Schema.Finite },
  UpdatedTip: { step: Schema.Finite, tip: Schema.Finite, value: Schema.String },
  ClickedAddTip: { step: Schema.Finite },
  ClickedRemoveTip: { step: Schema.Finite, tip: Schema.Finite },
  PickedRating: { rating: Schema.Finite },
  PressedRatingKey: { key: Schema.String, jump: Schema.Boolean },
  HoveredRating: { rating: Schema.Finite },
  LeftRating: {},
  FailedPhoto: { url: Schema.String },
  SubmittedForm: {},
})
export type RecipeFormMessage = typeof RecipeFormMessage.Type

/** A submit whose draft decodes, for the page to save */
export const RecipeFormEvents = UiSchema.TaggedEnum({
  Submitted: { draft: RecipeFormDraft },
})

// Focuses the first field that fails, each time a submit is refused. The
// form marks its failing fields `aria-invalid` as it renders, so they are
// in place by the time the attempt reaches the mount.
const FocusFirstInvalid = Mount.make(
  "FocusFirstInvalid",
  { args: { attempts: Schema.Finite } },
  (node: HTMLFormElement, _args, changes) =>
    changes.pipe(
      Stream.drop(1),
      Stream.runForEach(() =>
        Effect.sync(() => {
          node
            .querySelector<HTMLElement>("[aria-invalid=true]")
            ?.focus({ preventScroll: false })
        }),
      ),
      Effect.andThen(Effect.never),
    ),
)

// The arrows choose a rating as they move, like a radio group, so the focus
// follows the chosen star while it is in the row.
const FollowCheckedStar = Mount.make(
  "FollowCheckedStar",
  { args: { rating: Schema.String } },
  (node: HTMLElement, _args, changes) =>
    changes.pipe(
      Stream.drop(1),
      Stream.runForEach(() =>
        Effect.sync(() => {
          if (!node.contains(document.activeElement)) return
          node
            .querySelector<HTMLElement>("[aria-checked=true]")
            ?.focus({ preventScroll: true })
        }),
      ),
      Effect.andThen(Effect.never),
    ),
)

const RecipeFormModel = Schema.Struct({
  draft: RecipeFormDraft,
  // A submit was tried, so the failing fields show
  submitted: Schema.Boolean,
  attempts: Schema.Finite,
  unitOpen: Schema.NullOr(Schema.String),
  ratingHover: Schema.NullOr(Schema.Finite),
  failedPhoto: Schema.NullOr(Schema.String),
})
type Model = typeof RecipeFormModel.Type

const RecipeFormDef = Html.component({
  name: "RecipeForm",
  // `initialDraft` seeds the Model; later changes don't reach it. `saved`
  // leaves the draft out of history once the page has saved it, so Back
  // doesn't bring a saved recipe's draft back.
  props: Schema.Struct({
    initialDraft: RecipeFormDraft,
    variant: Schema.Literals(["add", "edit"]),
    saving: Schema.Boolean,
    saved: Schema.Boolean,
  }),
  model: RecipeFormModel,
  message: RecipeFormMessage,
  events: RecipeFormEvents,
  restore: (model, props) =>
    props.saved
      ? {
          draft: props.initialDraft,
          submitted: false,
          attempts: 0,
          unitOpen: null,
          ratingHover: null,
          failedPhoto: null,
        }
      : { ...model, unitOpen: null, ratingHover: null },
})

const replaceAt = <A>(
  items: ReadonlyArray<A>,
  index: number,
  f: (item: A) => A,
): ReadonlyArray<A> => items.map((item, i) => (i === index ? f(item) : item))

const removeAt = <A>(items: ReadonlyArray<A>, index: number) =>
  items.filter((_, i) => i !== index)

const unitKey = (group: number, index: number) => `${group}.${index}`

const ratingOf = (draft: RecipeFormDraft): number => {
  const rating = Number(draft.rating)
  return draft.rating === "" || !Number.isFinite(rating) ? 0 : rating
}

const nextRating = (current: number, key: string, jump: boolean) => {
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return jump ? 5 : Math.min(5, current + 1)
    case "ArrowLeft":
    case "ArrowUp":
      return jump ? 1 : Math.max(1, current - 1)
    case "Home":
      return 1
    case "End":
      return 5
    default:
      return current
  }
}

const updateGroups = (
  f: (
    groups: ReadonlyArray<IngredientGroupDraft>,
  ) => ReadonlyArray<IngredientGroupDraft>,
) =>
  RecipeFormDef.update(($) =>
    $.evolve({
      draft: (draft) => ({ ...draft, ingredients: f(draft.ingredients) }),
    }),
  )

const updateSteps = (
  f: (steps: ReadonlyArray<StepDraft>) => ReadonlyArray<StepDraft>,
) =>
  RecipeFormDef.update(($) =>
    $.evolve({ draft: (draft) => ({ ...draft, steps: f(draft.steps) }) }),
  )

const submittedForm = RecipeFormDef.update("SubmittedForm", ($) =>
  invalidDraftPaths($.model.draft).size === 0
    ? $.props.saving
      ? $.model
      : $.evolve({ submitted: true }).emit(
          RecipeFormEvents.Submitted({ draft: $.model.draft }),
        )
    : $.evolve({ submitted: true, attempts: (n) => n + 1 }),
)

// -----------------------------------------------------------------------------
// Pieces of the view
// -----------------------------------------------------------------------------

// The section headings match the recipe page's
const SectionHeading = <M>(h: Html.H<M>, title: string) =>
  h.h2
    .class(
      "font-display text-[22px] md:text-[24px] font-medium tracking-tight leading-none",
    )
    .children(title)

// A quiet icon button for taking a row away
const RemoveButton = <M>(
  h: Html.H<M>,
  label: string,
  onClick: M,
  icon: IconNode = Trash,
) =>
  h.button
    .attrs({ type: "button", "aria-label": label })
    .class(
      buttonClass(
        { variant: "ghost", size: "icon" },
        "size-9 shrink-0 text-muted-foreground hover:text-destructive",
      ),
    )
    .on("click", onClick)
    .children(Icon(h, icon))

// A small ghost button that adds a row, under the rows it adds to
const AddRowButton = <M>(h: Html.H<M>, label: string, onClick: M) =>
  h.button
    .attr("type", "button")
    .class(
      buttonClass(
        { variant: "ghost", size: "sm" },
        "-ml-2 [&_svg]:text-primary",
      ),
    )
    .on("click", onClick)
    .children(Icon(h, Plus), label)

const unitItems = [
  { value: "", label: "-" },
  ...Unit.literals.map((value) => ({ value, label: value })),
]

const unitSelect = RecipeFormDef.fragment(
  (h, model: Model, group: number, index: number, unit: string) => {
    const key = unitKey(group, index)
    return Select(h, {
      key,
      props: {
        open: model.unitOpen === key,
        items: unitItems,
        value: unit,
        alignItemWithTrigger: false,
        sideOffset: 4,
        align: "start",
      },
      onEmit: {
        RequestedOpen: () =>
          RecipeFormMessage.RequestedOpenUnit({ group, index }),
        RequestedClose: () => RecipeFormMessage.RequestedCloseUnit(),
        Picked: ({ value }) =>
          RecipeFormMessage.UpdatedIngredient({
            group,
            index,
            name: "unit",
            value: typeof value === "string" ? value : "",
          }),
        Settled: () => undefined,
      },
      view: (select) =>
        h.div(
          select
            .trigger(h.button)
            .attrs({
              "aria-label": "Unit",
              tabindex: "-1",
            })
            .class(
              "border-input data-[placeholder]:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 bg-card dark:bg-black/40 inset-shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:inset-shadow-none dark:shadow-[inset_0_1px_3px_rgb(0_0_0/0.6),inset_0_-1px_0_rgb(255_255_255/0.07)] flex h-9 w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-base md:text-sm whitespace-nowrap transition-[color,box-shadow,background-color] outline-none focus-visible:ring-[3px] cursor-pointer",
              unit === "" && "text-muted-foreground",
            )
            .children(
              select.value(h.span).class("line-clamp-1"),
              select
                .icon(h.span)
                .class("flex text-muted-foreground")
                .children(Icon(h, ChevronDown, { class: "size-4 opacity-50" })),
            ),
          select
            .positioner(h.div)
            .class("z-50 m-0 overflow-visible border-0 bg-transparent p-0")
            .children(
              select
                .popup(h.div)
                .class(
                  "bg-popover text-popover-foreground relative max-h-(--available-height) min-w-[max(8rem,var(--anchor-width))] overflow-x-hidden overflow-y-auto rounded-md border p-1 shadow-md outline-none motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95",
                )
                .children(
                  unitItems.map(({ value, label }) =>
                    select
                      .item({ element: h.div, value })
                      .class(
                        "data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-hidden select-none",
                      )
                      .children(
                        h.span
                          .class(
                            "absolute right-2 flex size-3.5 items-center justify-center",
                          )
                          .children(
                            select
                              .itemIndicator({ element: h.span, value })
                              ?.children(Icon(h, Check, { class: "size-4" })),
                          ),
                        select.itemText(h.div).children(label),
                      ),
                  ),
                ),
            ),
        ),
    })
  },
)

// The ingredients of a group: an amount, a unit and a name, with the column
// names once above the first row. The group's own remove button sits beside
// its name, so the rows keep their last column for the ingredient's.
const ingredientList = RecipeFormDef.fragment(
  (h, model: Model, invalid: ReadonlySet<string>, group: number) => {
    const ingredients = model.draft.ingredients[group]!.ingredients
    const path = (index: number, name: IngredientFieldName) =>
      fieldPath("ingredients", group, "ingredients", index, name)
    const update =
      (index: number, name: IngredientFieldName) => (value: string) =>
        RecipeFormMessage.UpdatedIngredient({ group, index, name, value })
    return h.div.class("flex flex-col gap-2").children(
      h.div
        .attr("aria-hidden", "true")
        .class("flex items-center gap-2 text-xs text-muted-foreground")
        .children(
          h.div.class("w-14 md:w-16").children("Amount"),
          h.div.class("w-[5.25rem] md:w-22").children("Unit"),
          h.div.class("flex-1").children("Ingredient"),
          h.div.class("w-9"),
        ),
      ingredients.map((ingredient, index) =>
        h.div
          .key(String(index))
          .class("flex items-center gap-2")
          .children(
            h.div.class("w-14 md:w-16").children(
              NumberField(h, {
                id: h.id("quantity", path(index, "quantity")),
                name: path(index, "quantity"),
                value: ingredient.quantity,
                onInput: update(index, "quantity"),
                invalid:
                  model.submitted && invalid.has(path(index, "quantity")),
                class: "no-step-button",
                ariaLabel: "Amount",
              }),
            ),
            h.div
              .class("w-[5.25rem] md:w-22")
              .children(unitSelect(h, model, group, index, ingredient.unit)),
            h.div.class("flex-1 min-w-0").children(
              TextInput(h, {
                id: h.id("ingredient", path(index, "name")),
                name: path(index, "name"),
                value: ingredient.name,
                onInput: update(index, "name"),
                invalid: model.submitted && invalid.has(path(index, "name")),
                ariaLabel: "Ingredient",
              }),
            ),
            ingredients.length > 1
              ? RemoveButton(
                  h,
                  "Remove ingredient",
                  RecipeFormMessage.ClickedRemoveIngredient({ group, index }),
                  X,
                )
              : h.div.attr("aria-hidden", "true").class("w-9 shrink-0"),
          ),
      ),
      h.div.children(
        AddRowButton(
          h,
          "Add ingredient",
          RecipeFormMessage.ClickedAddIngredient({ group }),
        ),
      ),
    )
  },
)

const ingredientGroup = RecipeFormDef.fragment(
  (h, model: Model, invalid: ReadonlySet<string>, group: number) => {
    const name = fieldPath("ingredients", group, "name")
    return h.div.class("flex flex-col gap-3").children(
      h.div.class("flex items-end gap-2").children(
        TextField(h, {
          id: h.id("group", group),
          name,
          label: "Group name",
          placeholder: "Ingredient group",
          value: model.draft.ingredients[group]!.name,
          onInput: (value) =>
            RecipeFormMessage.UpdatedGroupName({ group, value }),
          invalid: model.submitted && invalid.has(name),
        }),
        model.draft.ingredients.length > 1 &&
          RemoveButton(
            h,
            "Remove group",
            RecipeFormMessage.ClickedRemoveGroup({ group }),
          ),
      ),
      ingredientList(h, model, invalid, group),
    )
  },
)

// A step, numbered the way the recipe page numbers it, with its tips under it
const stepRow = RecipeFormDef.fragment(
  (h, model: Model, invalid: ReadonlySet<string>, step: number) => {
    const { text, tips } = model.draft.steps[step]!
    const textPath = fieldPath("steps", step, "text")
    return h.div.class("flex items-start gap-3").children(
      h.div
        .class(
          "w-8 shrink-0 pt-1 text-center font-display text-[28px] leading-none font-medium tabular-nums text-muted-foreground/60",
        )
        .children(String(step + 1)),
      h.div.class("flex min-w-0 flex-1 flex-col gap-2").children(
        TextAreaField(h, {
          id: h.id("step", step),
          name: textPath,
          placeholder: "What to do",
          value: text,
          onInput: (value) =>
            RecipeFormMessage.UpdatedStepText({ step, value }),
          invalid: model.submitted && invalid.has(textPath),
        }),
        tips.map((tip, index) => {
          const tipPath = fieldPath("steps", step, "tips", index)
          return h.div
            .key(String(index))
            .class("flex items-center gap-2")
            .children(
              Icon(h, Lightbulb, { class: "size-4 shrink-0 text-primary" }),
              TextInput(h, {
                id: h.id("tip", tipPath),
                name: tipPath,
                placeholder: "A tip for this step",
                value: tip,
                onInput: (value) =>
                  RecipeFormMessage.UpdatedTip({ step, tip: index, value }),
                invalid: model.submitted && invalid.has(tipPath),
                ariaLabel: "Tip",
              }),
              RemoveButton(
                h,
                "Remove tip",
                RecipeFormMessage.ClickedRemoveTip({ step, tip: index }),
                X,
              ),
            )
        }),
        h.div
          .class("flex items-center")
          .children(
            AddRowButton(
              h,
              "Add tip",
              RecipeFormMessage.ClickedAddTip({ step }),
            ),
            h.div.class("flex-1"),
            RemoveButton(
              h,
              "Remove step",
              RecipeFormMessage.ClickedRemoveStep({ step }),
            ),
          ),
      ),
    )
  },
)

// Five stars in a radio group. A click on the chosen star clears the rating;
// the arrows choose as they move and never clear it.
const ratingInput = RecipeFormDef.fragment((h, model: Model) => {
  const rating = ratingOf(model.draft)
  const shown = model.ratingHover ?? rating
  const labelId = h.id("rating-label")
  return FormItem(h).children(
    h.div
      .attr("id", labelId)
      .class(
        "flex items-center gap-2 text-sm leading-none font-medium select-none",
      )
      .children("Rating"),
    h.div.class("pt-1").children(
      h.div
        .attrs({ role: "radiogroup", "aria-labelledby": labelId })
        .class("inline-flex items-center gap-0.5")
        .on("mouseleave", RecipeFormMessage.LeftRating())
        .onMount(FollowCheckedStar({ rating: model.draft.rating }))
        .children(
          Arr.range(1, 5).map((star) =>
            h.button
              .key(String(star))
              .attrs({
                type: "button",
                role: "radio",
                "aria-checked": rating === star ? "true" : "false",
                "aria-label": `${star} of 5`,
                tabindex: (rating || 1) === star ? "0" : "-1",
                "data-active": star <= shown ? "true" : "false",
              })
              .class(
                "rounded-full p-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 cursor-pointer",
              )
              .on("click", RecipeFormMessage.PickedRating({ rating: star }))
              .on(
                "mouseenter",
                RecipeFormMessage.HoveredRating({ rating: star }),
              )
              .on(
                "keydown",
                ({ key, shift, meta }) =>
                  [
                    "ArrowRight",
                    "ArrowDown",
                    "ArrowLeft",
                    "ArrowUp",
                    "Home",
                    "End",
                  ].includes(key)
                    ? RecipeFormMessage.PressedRatingKey({
                        key,
                        jump: shift || meta,
                      })
                    : undefined,
                { preventDefault: true },
              )
              .children(
                Icon(h, Star, {
                  class: cn(
                    "size-5 transition-colors duration-200",
                    star <= shown && "fill-current",
                  ),
                }),
              ),
          ),
        ),
    ),
  )
})

// A link to the recipe's photo, with the photo under it once there is one,
// cropped the way the recipe page shows it
const imageUrlInput = RecipeFormDef.fragment((h, model: Model) => {
  const url = model.draft.imageUrl.trim()
  const id = h.id("imageUrl")
  return FormItem(h).children(
    FormLabel(h, id, "Photo"),
    TextInput(h, {
      id,
      name: "imageUrl",
      placeholder: "https://",
      value: model.draft.imageUrl,
      onInput: (value) =>
        RecipeFormMessage.UpdatedField({ name: "imageUrl", value }),
    }).attrs({
      inputmode: "url",
      autocomplete: "off",
      autocapitalize: "off",
      spellcheck: "false",
    }),
    url !== "" &&
      h.div
        .class("mt-1 aspect-[4/3] w-40 overflow-hidden rounded-xl bg-muted")
        .children(
          model.failedPhoto !== url &&
            h.img
              .key(url)
              .attrs({ src: url, alt: "", decoding: "async" })
              .class(
                "h-full w-full object-cover motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500",
              )
              .on("error", RecipeFormMessage.FailedPhoto({ url })),
        ),
  )
})

/**
 * The form is laid out like the recipe page it produces: the name in the
 * cookbook's title face, the facts in a row under it, then Ingredients and
 * Method under the same headings, with the steps numbered the same way.
 * There are no boxes around the sections; the headings and the space
 * between them do the grouping.
 */
const recipeFormView = RecipeFormDef.view((h, model) => {
  const invalid = invalidDraftPaths(model.draft)
  const shows = (path: string) => model.submitted && invalid.has(path)
  const field = (name: TextFieldName) => ({
    id: h.id(name),
    name,
    value: model.draft[name],
    onInput: (value: string) => RecipeFormMessage.UpdatedField({ name, value }),
    invalid: shows(name),
  })
  return h.form
    .attrs({ id: recipeFormId, novalidate: "" })
    .on("submit", RecipeFormMessage.SubmittedForm())
    .onMount(FocusFirstInvalid({ attempts: model.attempts }))
    .children(
      // On desktops the form keeps to a reading width at the page's left
      // edge, under the page title
      h.div.class("page-wide").children(
        h.div
          .class("flex flex-col gap-10 pt-3 pb-4 max-w-2xl md:gap-12 md:pt-4")
          .children(
            h.section.class("flex flex-col gap-4").children(
              TextField(h, {
                ...field("title"),
                label: "Recipe name",
                class:
                  "h-12 px-3.5 font-display text-[22px] md:h-14 md:px-4 md:text-[26px] font-medium tracking-tight",
              }),
              imageUrlInput(h, model),
              h.div.class("grid grid-cols-3 gap-3 md:gap-4").children(
                NumberField(h, {
                  ...field("prepTime"),
                  label: "Prep time",
                  suffix: "min",
                  suffixLabel: "minutes",
                  class: "no-step-button",
                }),
                NumberField(h, {
                  ...field("cookingTime"),
                  label: "Cook time",
                  suffix: "min",
                  suffixLabel: "minutes",
                  class: "no-step-button",
                }),
                NumberField(h, {
                  ...field("servings"),
                  label: "Servings",
                  class: "no-step-button",
                }),
              ),
              ratingInput(h, model),
              h.div.class("grid grid-cols-2 gap-3 md:gap-4").children(
                TextField(h, { ...field("sourceName"), label: "Source" }),
                TextField(h, {
                  ...field("sourceUrl"),
                  label: "Source link",
                  placeholder: "https://",
                }),
              ),
            ),
            h.section.class("flex flex-col gap-6").children(
              SectionHeading(h, "Ingredients"),
              h.div.class("flex flex-col gap-8").children(
                model.draft.ingredients.map((_, group) =>
                  h.div
                    .key(String(group))
                    .children(ingredientGroup(h, model, invalid, group)),
                ),
                h.div.children(
                  h.button
                    .attr("type", "button")
                    .class(buttonClass({ variant: "outline" }))
                    .on("click", RecipeFormMessage.ClickedAddGroup())
                    .children(Icon(h, Plus), "Add group"),
                ),
              ),
            ),
            h.section.class("flex flex-col gap-6").children(
              SectionHeading(h, "Method"),
              h.div.class("flex flex-col gap-6").children(
                model.draft.steps.map((_, step) =>
                  h.div
                    .key(String(step))
                    .children(stepRow(h, model, invalid, step)),
                ),
                h.div.class("md:pl-11").children(
                  h.button
                    .attr("type", "button")
                    .class(buttonClass({ variant: "outline" }))
                    .on("click", RecipeFormMessage.ClickedAddStep())
                    .children(Icon(h, Plus), "Add step"),
                ),
              ),
            ),
            h.div.class("pt-2").children(
              h.button
                .attr("type", "submit")
                .disabled(h.props.saving)
                .class(
                  buttonClass(
                    {},
                    "h-11 w-full rounded-full px-8 text-[15px] md:w-auto",
                  ),
                )
                .children(
                  h.props.variant === "add" ? "Add recipe" : "Save recipe",
                ),
            ),
          ),
      ),
    )
})

export const RecipeForm = RecipeFormDef.make({
  init: ($) => ({
    draft: $.props.initialDraft,
    submitted: false,
    attempts: 0,
    unitOpen: null,
    ratingHover: null,
    failedPhoto: null,
  }),
  update: {
    UpdatedField: ($, { name, value }) =>
      $.evolve({ draft: (draft) => ({ ...draft, [name]: value }) }),
    UpdatedGroupName: ($, { group, value }) =>
      $.combine(
        updateGroups((groups) =>
          replaceAt(groups, group, (g) => ({ ...g, name: value })),
        ),
      ),
    UpdatedIngredient: ($, { group, index, name, value }) =>
      $.combine(
        updateGroups((groups) =>
          replaceAt(groups, group, (g) => ({
            ...g,
            ingredients: replaceAt(g.ingredients, index, (i) => ({
              ...i,
              [name]: value,
            })),
          })),
        ),
        ($) => (name === "unit" ? $.evolve({ unitOpen: null }) : $.model),
      ),
    ClickedAddGroup: ($) =>
      $.combine(updateGroups((groups) => [...groups, emptyGroup])),
    ClickedRemoveGroup: ($, { group }) =>
      $.combine(updateGroups((groups) => removeAt(groups, group))),
    ClickedAddIngredient: ($, { group }) =>
      $.combine(
        updateGroups((groups) =>
          replaceAt(groups, group, (g) => ({
            ...g,
            ingredients: [...g.ingredients, emptyIngredient],
          })),
        ),
      ),
    ClickedRemoveIngredient: ($, { group, index }) =>
      $.combine(
        updateGroups((groups) =>
          replaceAt(groups, group, (g) => ({
            ...g,
            ingredients: removeAt(g.ingredients, index),
          })),
        ),
      ),
    RequestedOpenUnit: ($, { group, index }) =>
      $.evolve({ unitOpen: unitKey(group, index) }),
    RequestedCloseUnit: ($) => $.evolve({ unitOpen: null }),
    UpdatedStepText: ($, { step, value }) =>
      $.combine(
        updateSteps((steps) =>
          replaceAt(steps, step, (s) => ({ ...s, text: value })),
        ),
      ),
    ClickedAddStep: ($) =>
      $.combine(updateSteps((steps) => [...steps, emptyStep])),
    ClickedRemoveStep: ($, { step }) =>
      $.combine(updateSteps((steps) => removeAt(steps, step))),
    UpdatedTip: ($, { step, tip, value }) =>
      $.combine(
        updateSteps((steps) =>
          replaceAt(steps, step, (s) => ({
            ...s,
            tips: replaceAt(s.tips, tip, () => value),
          })),
        ),
      ),
    ClickedAddTip: ($, { step }) =>
      $.combine(
        updateSteps((steps) =>
          replaceAt(steps, step, (s) => ({ ...s, tips: [...s.tips, ""] })),
        ),
      ),
    ClickedRemoveTip: ($, { step, tip }) =>
      $.combine(
        updateSteps((steps) =>
          replaceAt(steps, step, (s) => ({
            ...s,
            tips: removeAt(s.tips, tip),
          })),
        ),
      ),
    // A tap on a touch screen hovers the star and never leaves it, so the
    // preview would hide a cleared rating; the new rating shows itself
    PickedRating: ($, { rating }) =>
      $.evolve({
        ratingHover: null,
        draft: (draft) => ({
          ...draft,
          rating: ratingOf(draft) === rating ? "" : String(rating),
        }),
      }),
    PressedRatingKey: ($, { key, jump }) => {
      const next = nextRating(ratingOf($.model.draft), key, jump)
      return $.evolve({
        ratingHover: null,
        draft: (draft) =>
          next === 0 ? draft : { ...draft, rating: String(next) },
      })
    },
    HoveredRating: ($, { rating }) => $.evolve({ ratingHover: rating }),
    LeftRating: ($) => $.evolve({ ratingHover: null }),
    FailedPhoto: ($, { url }) => $.evolve({ failedPhoto: url }),
    SubmittedForm: submittedForm,
  },
  view: recipeFormView,
})

// -----------------------------------------------------------------------------
// The frame around the form
// -----------------------------------------------------------------------------

/**
 * The bar above the form: a way back and the page's title, with room for
 * one action on the right. On phones it stays put while the form scrolls.
 */
export const RecipeFormHeader = <M>(
  h: Html.H<M>,
  options: {
    readonly title: string
    readonly onBack: M
    readonly action?: View.Input<M> | undefined
  },
) =>
  h.header
    .class(
      "bg-background border-b border-border sticky top-bar-offset z-10 md:border-b-0",
    )
    .children(
      h.div.class("page-wide py-4 md:pt-6 md:pb-2").children(
        h.div.class("flex items-center gap-3 -ml-2 md:min-h-11").children(
          h.button
            .attrs({ type: "button", "aria-label": "Back" })
            .class(buttonClass({ variant: "ghost", size: "sm" }, "p-2"))
            .on("click", options.onBack)
            .children(Icon(h, ArrowLeft, { class: "w-5 h-5" })),
          h.h1
            .class(
              "text-lg font-semibold line-clamp-1 flex-1 md:font-display md:text-[32px] md:leading-tight md:font-medium md:tracking-tight",
            )
            .children(options.title),
          options.action,
        ),
      ),
    )

export const RecipeFormSkeleton = <M>(h: Html.H<M>) => {
  const block = (...extra: ReadonlyArray<string>) =>
    h.div.class(cn("bg-accent animate-pulse rounded-md", ...extra))
  return h.div
    .class("page-wide")
    .children(
      h.div
        .class("flex flex-col gap-10 pt-20 max-w-2xl md:pt-24")
        .children(
          h.div
            .class("flex flex-col gap-4")
            .children(
              block("h-12 w-full md:h-14"),
              block("h-9 w-full"),
              block("h-9 w-2/3"),
            ),
          block("h-64 w-full"),
          block("h-48 w-full"),
        ),
    )
}

export const NoRecipeFound = <M>(h: Html.H<M>) =>
  h.div
    .class("p-4 text-center text-gray-600")
    .children(
      h.h2.class("text-xl font-semibold mb-2").children("Recipe Not Found"),
      h.p
        .class("text-sm")
        .children(
          "The recipe you are looking for does not exist or has been removed.",
        ),
    )

// Saving and leaving, for the pages that draw the form

/** The recipe a submitted draft saves. The form has checked it, so a failure here is a bug */
export const decodeDraft = (draft: RecipeFormDraft): Recipe =>
  Schema.decodeSync(RecipeInsert)(
    Schema.decodeUnknownSync(RecipeFormSchema)(draft),
  )

/** Logs a failed save and tells the user, succeeding with `null` */
export const reportSaveFailure = <A>(effect: Effect.Effect<A, unknown>) =>
  effect.pipe(
    Effect.tapCause(Effect.logError),
    Effect.catchCause(() =>
      Effect.sync(() => {
        toast.error("Couldn't save the recipe")
        return null
      }),
    ),
  )

/**
 * Leaves the form: back where the user came from, or to `fallback` when the
 * form was opened directly. The edit is persisted first, since going back
 * can leave the document.
 */
export const leaveRecipeForm = (fallback: string) =>
  Effect.sync(() => {
    if (window.history.length > 1) window.history.back()
    else window.location.assign(fallback)
  })
