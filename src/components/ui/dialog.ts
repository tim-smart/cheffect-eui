/**
 * shadcn's Dialog and AlertDialog looks, for `@effect/ui-kit`'s headless
 * `Dialog` and `AlertDialog` parts. The kit sets `data-starting-style` on
 * the first frame and `data-ending-style` while it closes, so the
 * transitions start from and end in the hidden style.
 */
import { cn } from "../../lib/utils.ts"

const fade =
  "motion-safe:transition-opacity motion-safe:duration-200 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-150"

/** The dimmed layer over the page */
export const dialogBackdropClass = cn("fixed inset-0 z-50 bg-black/80", fade)

/** Centres the popup */
export const dialogViewportClass =
  "fixed inset-0 z-50 grid place-items-center p-4 pointer-events-none"

/** The box with the content */
export const dialogPopupClass = (
  ...extra: ReadonlyArray<string | false | undefined>
) =>
  cn(
    "pointer-events-auto relative grid w-full max-w-lg gap-4 border bg-background p-6 shadow-lg rounded-lg outline-none",
    "motion-safe:transition-[opacity,scale] motion-safe:duration-200 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:duration-150",
    ...extra,
  )

export const dialogHeaderClass =
  "flex flex-col space-y-2 text-center sm:text-left"

export const dialogFooterClass =
  "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"

export const dialogTitleClass = "text-lg font-semibold"

export const dialogDescriptionClass = "text-sm text-muted-foreground"
