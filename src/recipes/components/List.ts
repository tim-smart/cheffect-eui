/**
 * Recipes as rows, for the pickers: a thumbnail, the title, and time,
 * servings and rating. The recipes page draws photo tiles instead, with
 * `Tiles`.
 */
import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import type { Recipe } from "#domain/Recipe"
import type { Html } from "@effect/ui/html"
import * as Duration from "effect/Duration"
import * as Option from "effect/Option"
import { ArrowRight, ChefHat, Clock, Star, Users } from "lucide"
import { cn, quantityFormatter } from "../../lib/utils.ts"
import { recipeHref } from "../../routes.ts"
import { AddRecipeButton } from "./AddRecipeButton.ts"

/** What stands in for a missing photo: a faint chef's hat */
export const Placeholder = <M>(h: Html.H<M>) =>
  h.div
    .class("bg-border w-full h-full p-[15%]")
    .children(Icon(h, ChefHat, { class: "w-full h-full opacity-20" }))

/** The recipes whose photo failed to load, by id string, and the message
 * that adds one */
export interface PhotoFailures<M> {
  readonly failed: ReadonlyArray<string>
  readonly onError: (id: string) => M
}

/**
 * A recipe's photo in a square, over the placeholder, so the placeholder
 * shows when the photo is missing or fails to load. Size it with `class`.
 */
export const RecipeThumbnail = <M>(
  h: Html.H<M>,
  recipe: Recipe,
  className: string,
  photos: PhotoFailures<M>,
) =>
  h.div.class(cn("relative shrink-0 overflow-hidden", className)).children(
    Placeholder(h),
    recipe.imageUrl !== null && !photos.failed.includes(recipe.idString)
      ? h.img
          .attrs({
            src: recipe.imageUrl,
            alt: "",
            // decoded off the main thread, so a week's photos don't hold up
            // the frames of its slide
            decoding: "async",
          })
          .class("absolute inset-0 w-full h-full object-cover")
          .on("error", photos.onError(recipe.idString))
      : null,
  )

/** Time and servings, as "40m • 4 servings", for a meal on a day */
export const recipeSummary = (recipe: Recipe): string =>
  [
    ...Option.match(recipe.totalTime, {
      onNone: () => [],
      onSome: (duration) => [Duration.format(duration)],
    }),
    ...(recipe.servings
      ? [`${quantityFormatter.format(recipe.servingsDisplay!)} servings`]
      : []),
  ].join(" • ")

const NoResults = <M>(h: Html.H<M>, searchQuery: string) =>
  h.div
    .class(
      "text-center py-16 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-90 motion-safe:duration-500",
    )
    .children(
      Icon(h, ChefHat, {
        class: "w-16 h-16 text-muted-foreground/50 mx-auto mb-4",
      }),
      h.h3.class("text-lg font-medium mb-2").children("No recipes found"),
      h.p
        .class("text-muted-foreground mb-6 px-4")
        .children(
          searchQuery
            ? "Try adjusting your search terms"
            : "Start by adding your first recipe",
        ),
      AddRecipeButton(h, { props: { large: true } }),
    )

const RecipeCard = <M>(
  h: Html.H<M>,
  recipe: Recipe,
  onSelect: ((recipe: Recipe) => M) | undefined,
  photos: PhotoFailures<M>,
) => {
  const link = h.a
    .key(recipe.idString)
    .attr("href", recipeHref(recipe.idString))
    .class("block bg-card active:bg-card/50 transition-colors")
  return (
    onSelect
      ? link.on("click", () => onSelect(recipe), { preventDefault: true })
      : link
  ).children(
    h.div.class("flex items-center h-20").children(
      RecipeThumbnail(h, recipe, "h-full aspect-square", photos),
      h.div.class("flex-1 flex-col p-3").children(
        h.h3.class("mb-1 line-clamp-1 pr-1").children(recipe.title),
        h.div
          .class("flex items-center gap-2 text-sm text-muted-foreground")
          .children(
            Option.match(recipe.totalTime, {
              onNone: () => null,
              onSome: (d) =>
                h.div
                  .class("flex items-center gap-0.5")
                  .children(
                    Icon(h, Clock, { class: "w-4 h-4" }),
                    h.span.children(Duration.format(d)),
                  ),
            }),
            recipe.servings !== null
              ? h.div
                  .class("flex items-center gap-0.5")
                  .children(
                    Icon(h, Users, { class: "w-4 h-4" }),
                    h.span.children(String(recipe.servingsDisplay)),
                  )
              : null,
            recipe.rating !== null
              ? h.div.class("flex items-center gap-0.5").children(
                  Icon(h, Star, {
                    class: "w-3 h-3 fill-yellow-400 text-yellow-400",
                  }),
                  h.span.children(String(recipe.rating)),
                )
              : null,
          ),
      ),
      onSelect
        ? h.div.children(
            h.span
              .attr("aria-hidden", "true")
              .class(
                buttonClass({ variant: "ghost", size: "icon" }, "h-8 w-8 mr-2"),
              )
              .children(Icon(h, ArrowRight, { class: "w-4 h-4" })),
          )
        : null,
    ),
  )
}

/**
 * The recipes as rows. With `onSelect`, pressing a row picks it rather than
 * opening the recipe.
 */
export const RecipeList = <M>(
  h: Html.H<M>,
  recipes: ReadonlyArray<Recipe>,
  options: {
    readonly searchQuery: string
    readonly onSelect?: ((recipe: Recipe) => M) | undefined
    readonly rounded?: boolean | undefined
    readonly photos: PhotoFailures<M>
  },
) =>
  recipes.length === 0
    ? NoResults(h, options.searchQuery)
    : h.div
        .class(
          cn(
            options.rounded !== false && "rounded-lg border",
            "overflow-hidden divide-y divide-border border-border relative last:border-b",
          ),
        )
        .children(
          recipes.map((recipe) =>
            RecipeCard(h, recipe, options.onSelect, options.photos),
          ),
        )
