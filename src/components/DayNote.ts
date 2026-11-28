/**
 * A day's note, for the meal plan and menu days. Headless: the day row draws
 * the note button and the field where it wants them.
 *
 * Opening it from the note button focuses the field, and leaving the field
 * empty closes it again, so an empty box never stays on a day. The note is
 * saved when the field loses focus or the button closes it, and `Saved`
 * carries what was typed; the consumer writes it, and an empty one removes
 * the day's note.
 *
 * Key it by its day: a new day starts over, as if the row had just mounted.
 */
import { Component, UiSchema } from "@effect/ui"
import { Html, HtmlCommand } from "@effect/ui/html"
import { Schema } from "effect"

export const DayNoteMessage = UiSchema.TaggedEnum({
  ClickedToggle: {},
  UpdatedDraft: { value: Schema.String },
  FocusedField: {},
  BlurredField: {},
})

export const DayNoteEvents = UiSchema.TaggedEnum({
  Saved: { note: Schema.String },
})

const Field = Html.ref("DayNote.field", "textarea")

const silent = () => Component.noop

/** The look of the note field */
export const dayNoteFieldClass =
  "block w-full resize-none field-sizing-content rounded-xl bg-card px-3 py-2 text-[15px] leading-snug placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"

export const DayNote = Html.component({
  name: "DayNote",
  props: Schema.Struct({
    /** The day's saved note, `""` when it has none */
    saved: Schema.String,
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    draft: Schema.String,
    /** The saved note the draft was typed over. Once the saved note
     * changes, on another device say, the draft is stale and the field shows
     * the saved note. */
    over: Schema.String,
    /** Set while the button closes the note, so a blur as the field goes
     * away doesn't save it a second time */
    closing: Schema.Boolean,
  }),
  message: DayNoteMessage,
  events: DayNoteEvents,
}).make({
  init: ($) => ({
    open: $.props.saved !== "",
    draft: $.props.saved,
    over: $.props.saved,
    closing: false,
  }),
  update: ($, message) => {
    const draft = $.model.over === $.props.saved ? $.model.draft : $.props.saved
    return DayNoteMessage.match(message, {
      ClickedToggle: () =>
        $.model.open
          ? $.evolve({ open: false, closing: true }).emit(
              DayNoteEvents.Saved({ note: draft }),
            )
          : $.evolve({ open: true, closing: false }).run(
              HtmlCommand.focus(Field, silent),
            ),
      UpdatedDraft: ({ value }) =>
        $.evolve({ draft: value, over: $.props.saved }),
      FocusedField: () => $.evolve({ closing: false }),
      BlurredField: () =>
        $.model.closing
          ? $.model
          : $.evolve({ open: draft.trim() !== "" }).emit(
              DayNoteEvents.Saved({ note: draft }),
            ),
    })
  },
  parts: (p, model) => {
    const draft = model.over === p.props.saved ? model.draft : p.props.saved
    return {
      open: model.open,
      /** Whether the day has a saved note, for the button's icon */
      hasNote: p.props.saved !== "",
      toggle: p.part("button", (b) =>
        b
          .attrs({
            type: "button",
            "aria-label": model.open ? "Close note" : "Add a note",
            "aria-expanded": String(model.open),
          })
          // Pressing the button would blur the field, and an empty field
          // closes on blur, so the click would then open it again. Keeping
          // the field focused through the press leaves opening and closing
          // to the click alone.
          .on("mousedown", () => undefined, { preventDefault: "always" })
          .on("click", DayNoteMessage.ClickedToggle()),
      ),
      /** `undefined` while the note is closed */
      field: model.open
        ? p.part("textarea", (b) =>
            b
              .ref(Field)
              .attrs({
                placeholder: "Add a note…",
                "aria-label": "Note for this day",
                rows: "1",
              })
              .value(draft)
              .on("input", ({ value }) =>
                DayNoteMessage.UpdatedDraft({ value }),
              )
              .on("focus", DayNoteMessage.FocusedField())
              .on("blur", DayNoteMessage.BlurredField()),
          )
        : undefined,
    }
  },
})
