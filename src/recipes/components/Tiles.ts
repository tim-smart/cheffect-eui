import { Icon } from "#components/Icon"
import type { Recipe } from "#domain/Recipe"
import type { Html } from "@effect/ui/html"
import * as Duration from "effect/Duration"
import * as Option from "effect/Option"
import { ChefHat, Star } from "lucide"
import { recipeHref } from "../../routes.ts"

/** Time and servings, as "40m · Serves 4" */
export const recipeMeta = (recipe: Recipe): ReadonlyArray<string> => [
  ...Option.match(recipe.totalTime, {
    onNone: () => [],
    onSome: (d) => [Duration.format(d)],
  }),
  ...(recipe.servings !== null ? [`Serves ${recipe.servingsDisplay}`] : []),
]

/**
 * A recipe as a photo tile. A recipe without a photo, or whose photo fails,
 * gets a tile of its own: its initial in the display face on the brand's
 * warm tint, which reads as a recipe rather than a photo that never arrived.
 */
export const RecipeTile = <M>(
  h: Html.H<M>,
  recipe: Recipe,
  options: {
    readonly photoFailed: boolean
    readonly onPhotoError: M
  },
) => {
  const meta = recipeMeta(recipe)
  const initial = [...recipe.title.trim()][0]?.toUpperCase() ?? ""
  const photo = recipe.imageUrl !== null && !options.photoFailed
  return h.a
    .attr("href", recipeHref(recipe.idString))
    .class(
      "group block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
    )
    .children(
      // The frame presses in, not the photo inside it. Photos keep one 4:3
      // crop at every width; a hairline inside the edge stops a pale photo
      // dissolving into the page
      h.div
        .class(
          "relative aspect-[4/3] overflow-hidden rounded-xl bg-muted motion-safe:transition-[scale] motion-safe:duration-150 motion-safe:ease-out motion-safe:group-active:scale-[0.97] after:pointer-events-none after:absolute after:inset-0 after:rounded-xl after:ring-1 after:ring-inset after:ring-foreground/8",
        )
        .children(
          photo
            ? h.img
                .attrs({
                  src: recipe.imageUrl!,
                  alt: "",
                  loading: "lazy",
                  decoding: "async",
                })
                .class(
                  "absolute inset-0 h-full w-full object-cover motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500",
                )
                .on("error", options.onPhotoError)
            : h.div
                .attr("aria-hidden", "true")
                .class(
                  "absolute inset-0 flex items-center justify-center bg-primary-muted text-primary/80",
                )
                .children(
                  initial
                    ? h.span
                        .class(
                          "font-display text-[44px] md:text-[56px] font-medium leading-none",
                        )
                        .children(initial)
                    : Icon(h, ChefHat, { class: "size-10 opacity-60" }),
                ),
        ),
      h.div
        .class("mt-2 h-16 md:mt-3")
        .children(
          h.h3
            .class(
              "font-display text-[16px] md:text-[17px] font-medium leading-[22px] line-clamp-2",
            )
            .children(recipe.title),
          h.p
            .class(
              "mt-0.5 flex h-[18px] items-center gap-1 text-[12.5px] leading-[18px] text-muted-foreground tabular-nums",
            )
            .children(
              meta.join(" · "),
              recipe.rating !== null && [
                meta.length > 0 ? " · " : "",
                Icon(h, Star, { class: "size-3 fill-current" }),
                String(recipe.rating),
              ],
            ),
        ),
    )
}
