/**
 * Form helpers shared by cheffect's forms: Schema validation that reports
 * which fields fail, by path, and the labelled fields the forms draw.
 *
 * A form keeps its values as typed, as strings, in its Model and derives the
 * failing fields from them with `invalidPaths` on every render, so an error
 * is never stored and goes as soon as the field is fixed.
 */
import type { Html } from "@effect/ui/html"
import * as Schema from "effect/Schema"
import { inputClass, labelClass, textareaClass } from "@/components/ui/input"
import { cn } from "@/lib/utils"

// -----------------------------------------------------------------------------
// Validation
// -----------------------------------------------------------------------------

/** A field's path, as `ingredients.0.name` */
export const fieldPath = (
  ...segments: ReadonlyArray<string | number>
): string => segments.join(".")

/**
 * The paths of every field that fails `schema`, all of them rather than
 * the first. Empty when `value` decodes.
 */
export const invalidPaths = <S extends Schema.Decoder<unknown>>(
  schema: S,
  value: unknown,
): ReadonlySet<string> => {
  const result = Schema.toStandardSchemaV1(schema, {
    parseOptions: { errors: "all" },
  })["~standard"].validate(value)
  if (result instanceof Promise || result.issues === undefined) {
    return new Set()
  }
  return new Set(
    result.issues.map((issue) =>
      (issue.path ?? [])
        .map((segment) =>
          String(typeof segment === "object" ? segment.key : segment),
        )
        .join("."),
    ),
  )
}

// -----------------------------------------------------------------------------
// Fields
// -----------------------------------------------------------------------------

type Extra = ReadonlyArray<string | false | null | undefined>

/** A field's frame: its label above its control */
export const FormItem = <M>(h: Html.H<M>, ...extra: Extra) =>
  h.div.class(cn("grid w-full gap-2", ...extra))

export const FormLabel = <M>(h: Html.H<M>, id: string, label: string) =>
  h.label.attr("for", id).class(labelClass()).children(label)

export interface TextFieldOptions<M> {
  readonly id: string
  readonly name: string
  readonly value: string
  readonly onInput: (value: string) => M
  readonly label?: string | undefined
  /** Names a field without a visible label */
  readonly ariaLabel?: string | undefined
  readonly placeholder?: string | undefined
  readonly invalid?: boolean | undefined
  readonly class?: string | undefined
}

/** A text input, with its label when it has one */
export const TextField = <M>(h: Html.H<M>, options: TextFieldOptions<M>) =>
  FormItem(h).children(
    options.label !== undefined && FormLabel(h, options.id, options.label),
    TextInput(h, options),
  )

/** The bare input of a `TextField`, for rows that label their columns */
export const TextInput = <M>(
  h: Html.H<M>,
  options: Omit<TextFieldOptions<M>, "label">,
) =>
  h.input
    .attrs({
      id: options.id,
      name: options.name,
      type: "text",
      placeholder: options.placeholder,
      "aria-label": options.ariaLabel,
      "aria-invalid": options.invalid ? "true" : undefined,
    })
    .class(inputClass(options.class))
    .value(options.value)
    .on("input", ({ value }) => options.onInput(value))

/** A textarea that grows with its text */
export const TextAreaField = <M>(h: Html.H<M>, options: TextFieldOptions<M>) =>
  FormItem(h).children(
    options.label !== undefined && FormLabel(h, options.id, options.label),
    h.textarea
      .attrs({
        id: options.id,
        name: options.name,
        placeholder: options.placeholder,
        "aria-label": options.ariaLabel,
        "aria-invalid": options.invalid ? "true" : undefined,
      })
      .class(textareaClass(options.class))
      .value(options.value)
      .on("input", ({ value }) => options.onInput(value)),
  )

export interface NumberFieldOptions<M> extends TextFieldOptions<M> {
  /** A unit shown inside the field after the number, like "min" */
  readonly suffix?: string | undefined
  /** The unit in full for assistive technology, like "minutes" */
  readonly suffixLabel?: string | undefined
}

const numberAttrs = <M>(options: NumberFieldOptions<M>) => ({
  id: options.id,
  name: options.name,
  type: "number",
  step: "any",
  inputmode: "decimal",
  placeholder: options.placeholder,
  "aria-label": options.ariaLabel,
  "aria-invalid": options.invalid ? "true" : undefined,
})

/** A number input, with a unit inside it when it has a suffix */
export const NumberField = <M>(
  h: Html.H<M>,
  options: NumberFieldOptions<M>,
) => {
  const suffixId = `${options.id}-suffix`
  return FormItem(h).children(
    options.label !== undefined && FormLabel(h, options.id, options.label),
    options.suffix === undefined
      ? h.input
          .attrs(numberAttrs(options))
          .class(inputClass(options.class))
          .value(options.value)
          .on("input", ({ value }) => options.onInput(value))
      : // The group takes its input's focus and invalid styles
        h.div
          .attr("role", "group")
          .class(
            "border-input bg-card dark:bg-black/40 inset-shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:inset-shadow-none dark:shadow-[inset_0_1px_3px_rgb(0_0_0/0.6),inset_0_-1px_0_rgb(255_255_255/0.07)] relative flex h-9 w-full items-center rounded-md border outline-none transition-[color,box-shadow,background-color]",
            "has-[input:focus-visible]:border-ring has-[input:focus-visible]:ring-ring/50 has-[input:focus-visible]:ring-[3px]",
            "has-[[aria-invalid=true]]:ring-destructive/20 has-[[aria-invalid=true]]:border-destructive dark:has-[[aria-invalid=true]]:ring-destructive/40",
          )
          .children(
            h.input
              .attrs({
                ...numberAttrs(options),
                "aria-describedby": suffixId,
              })
              .class(
                inputClass(
                  "flex-1 rounded-none border-0 bg-transparent pr-2 inset-shadow-none shadow-none focus-visible:ring-0 dark:bg-transparent dark:inset-shadow-none dark:shadow-none",
                  options.class,
                ),
              )
              .value(options.value)
              .on("input", ({ value }) => options.onInput(value)),
            h.span
              .attr("id", suffixId)
              .class(
                "order-last flex cursor-text select-none items-center pr-3 text-sm text-muted-foreground",
              )
              .children(
                options.suffixLabel === undefined
                  ? options.suffix
                  : [
                      h.span
                        .attr("aria-hidden", "true")
                        .children(options.suffix),
                      h.span.class("sr-only").children(options.suffixLabel),
                    ],
              ),
          ),
  )
}
