/**
 * shadcn's Input, Textarea, Label, Switch and Checkbox looks, for plain
 * elements and `@effect/ui-kit` parts.
 */
import { cn } from "../../lib/utils.ts"

type Extra = ReadonlyArray<string | false | null | undefined>

const field =
  "border-input bg-card dark:bg-black/40 inset-shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:inset-shadow-none dark:shadow-[inset_0_1px_3px_rgb(0_0_0/0.6),inset_0_-1px_0_rgb(255_255_255/0.07)] rounded-md border text-base transition-[color,box-shadow,background-color] outline-none placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive"

export const inputClass = (...extra: Extra): string =>
  cn(field, "flex h-9 w-full min-w-0 px-3 py-1", ...extra)

export const textareaClass = (...extra: Extra): string =>
  cn(field, "flex field-sizing-content min-h-16 w-full px-3 py-2", ...extra)

export const labelClass = (...extra: Extra): string =>
  cn(
    "flex items-center gap-2 text-sm leading-none font-medium select-none peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
    ...extra,
  )

/** A ui-kit Switch's root; the kit sets `data-checked` / `data-unchecked` */
export const switchClass = (...extra: Extra): string =>
  cn(
    "peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[checked]:bg-primary data-[unchecked]:bg-input",
    ...extra,
  )

export const switchThumbClass =
  "pointer-events-none block h-4 w-4 rounded-full bg-background shadow-lg ring-0 transition-transform data-[checked]:translate-x-4 data-[unchecked]:translate-x-0"

/** A ui-kit Checkbox's root */
export const checkboxClass = (...extra: Extra): string =>
  cn(
    "peer inline-flex items-center justify-center border-input dark:bg-input/30 data-[checked]:bg-primary data-[checked]:text-primary-foreground dark:data-[checked]:bg-primary data-[checked]:border-primary focus-visible:border-ring focus-visible:ring-ring/50 size-4 shrink-0 rounded-[4px] border shadow-xs transition-[background-color,border-color,box-shadow] duration-200 outline-none focus-visible:ring-[3px] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 cursor-pointer",
    ...extra,
  )
