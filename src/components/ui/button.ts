import { cn } from "../../lib/utils.ts"

export type ButtonVariant =
  "default" | "destructive" | "outline" | "secondary" | "ghost" | "link"

export type ButtonSize = "default" | "xs" | "sm" | "lg" | "icon"

const base =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-[color,background-color,border-color,opacity,scale] duration-150 motion-safe:active:scale-[0.97] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer"

const variants: Record<ButtonVariant, string> = {
  default: "bg-primary text-primary-foreground shadow hover:bg-primary/90",
  destructive: "bg-destructive text-white shadow-sm hover:bg-destructive/90",
  outline:
    "border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground",
  secondary:
    "bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80",
  ghost: "hover:bg-accent hover:text-accent-foreground",
  link: "text-primary underline-offset-4 hover:underline",
}

const sizes: Record<ButtonSize, string> = {
  default: "h-9 px-4 py-2",
  xs: "h-6 rounded-md px-2 text-xs",
  sm: "h-8 rounded-md px-3 text-xs",
  lg: "h-10 rounded-md px-8",
  icon: "h-9 w-9",
}

/**
 * The classes of cheffect's buttons, the shadcn ones it had before the port.
 * Apply them to any `h.button` or `h.a`, or to a kit part's element:
 * `h.button.class(buttonClass({ variant: "ghost", size: "icon" }))`.
 */
export const buttonClass = (
  options: {
    readonly variant?: ButtonVariant | undefined
    readonly size?: ButtonSize | undefined
  } = {},
  ...extra: ReadonlyArray<string | false | null | undefined>
): string =>
  cn(
    base,
    variants[options.variant ?? "default"],
    sizes[options.size ?? "default"],
    ...extra,
  )
