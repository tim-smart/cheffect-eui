import { Icon } from "#components/Icon"
import { Timer, TimerIdFromString } from "#domain/Timer"
import type { TimerState } from "#queries/timers/ActiveTimers"
import { ActiveTimers } from "#queries/timers/ActiveTimers"
import { Command, Component, UiSchema } from "@effect/ui"
import { Menu } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { Context, Duration, Effect, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Pause, Play, Plus, Trash2 } from "lucide"
import { writeEvent } from "../../database/services/EventLog.ts"
import {
  addTimerDuration,
  dismissTimer,
  toggleTimer,
} from "../services/timers.ts"
type WriteServices = Effect.Services<ReturnType<typeof writeEvent>>
const decodeTimerId = Schema.decodeSync(TimerIdFromString)
const run =
  <R>(context: Context.Context<R>) =>
  <E>(effect: Effect.Effect<unknown, E, R>) =>
    effect.pipe(
      Effect.provideContext(context),
      Effect.asVoid,
      Effect.catchCause(Effect.logWarning),
    )
export class DismissTimer extends Command.Service<DismissTimer>()(
  "timers/DismissTimer",
  { args: { id: Schema.String } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<WriteServices>(),
      (context) =>
        ({ id }) =>
          run(context)(dismissTimer(decodeTimerId(id))),
    ),
  )
}
/** Pauses a running timer, or resumes a paused one */
export class ToggleTimer extends Command.Service<ToggleTimer>()(
  "timers/ToggleTimer",
  { args: { timer: Timer } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<WriteServices>(),
      (context) =>
        ({ timer }) =>
          run(context)(toggleTimer(timer)),
    ),
  )
}
export class AddTimerDuration extends Command.Service<AddTimerDuration>()(
  "timers/AddTimerDuration",
  { args: { timer: Timer, minutes: Schema.Finite } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<WriteServices>(),
      (context) =>
        ({ timer, minutes }) =>
          run(context)(addTimerDuration(timer, Duration.minutes(minutes))),
    ),
  )
}

const MAX_VISIBLE_TIMERS = 4
const RING_SIZE = 56
const RING_STROKE = 5
const ringRadius = (RING_SIZE - RING_STROKE) / 2
const circumference = 2 * Math.PI * ringRadius

const formatRemaining = (remainingMs: number) => {
  const totalSeconds = Math.max(0, Math.round(remainingMs / 1000))
  if (totalSeconds < 60) return `${totalSeconds}s`
  const totalMinutes = Math.round(totalSeconds / 60)
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes === 0 ? `${hours}h` : `${hours}h${minutes}m`
}

const isLongTimer = (state: TimerState) =>
  Duration.toMillis(state.timer.duration) >
  Duration.toMillis(Duration.minutes(60))

// A timer's menu offers the extra time that suits its length
const menuItems = (state: TimerState) => [
  ...(isLongTimer(state)
    ? [
        { value: "add-5", label: "Add 5 minutes" },
        { value: "add-15", label: "Add 15 minutes" },
      ]
    : [
        { value: "add-1", label: "Add 1 minute" },
        { value: "add-5", label: "Add 5 minutes" },
      ]),
  ...(state.status === "Completed"
    ? []
    : [
        {
          value: "toggle",
          label: state.status === "Paused" ? "Resume" : "Pause",
        },
      ]),
  { value: "dismiss", label: "Dismiss" },
]

const itemClass =
  "relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground [&_svg]:size-4 [&_svg]:text-muted-foreground"

export const TimerListMessage = UiSchema.TaggedEnum({
  RequestedOpenTimerMenu: { id: Schema.String },
  RequestedCloseTimerMenu: {},
  PickedTimerMenuItem: { id: Schema.String, value: Schema.String },
})

/**
 * The running timers as rings counting down, each with a menu to add time,
 * pause or dismiss it. Draws nothing while there are none.
 */
export const TimerListNoDeps = Html.component({
  name: "TimerList",
  model: Schema.Struct({ openMenu: Schema.NullOr(Schema.String) }),
  message: TimerListMessage,
  queries: {
    timers: { query: ActiveTimers, args: () => ({}), restore: false },
  },
  restore: false,
}).make({
  init: () => ({ openMenu: null }),
  update: {
    RequestedOpenTimerMenu: ($, { id }) => $.evolve({ openMenu: id }),
    RequestedCloseTimerMenu: ($) => $.evolve({ openMenu: null }),
    PickedTimerMenuItem: ($, { id, value }) => {
      const timers = AsyncResult.isSuccess($.queries.timers)
        ? $.queries.timers.value
        : []
      const state = timers.find((state) => state.timer.idString === id)
      if (state === undefined) return $.evolve({ openMenu: null })
      const timer = state.timer
      // Adding time keeps the menu open, so it can be pressed again
      switch (value) {
        case "add-1":
          return $.run(AddTimerDuration.make({ timer, minutes: 1 }))
        case "add-5":
          return $.run(AddTimerDuration.make({ timer, minutes: 5 }))
        case "add-15":
          return $.run(AddTimerDuration.make({ timer, minutes: 15 }))
        case "toggle":
          return $.evolve({ openMenu: null }).run(ToggleTimer.make({ timer }))
        case "dismiss":
          return $.evolve({ openMenu: null }).run(
            DismissTimer.make({ id: timer.idString }),
          )
        default:
          return $.model
      }
    },
  },
  view: (h, model) => {
    const result = h.queries.timers
    const timers = AsyncResult.isSuccess(result) ? result.value : []
    const visible = timers.slice(0, MAX_VISIBLE_TIMERS)
    const hiddenCount = timers.length - visible.length

    return h.div
      .class(
        "flex flex-wrap items-center justify-end gap-3",
        timers.length === 0 && "hidden",
      )
      .children(
        visible.map((state) => {
          const id = state.timer.idString
          const completed = state.status === "Completed"
          const items = menuItems(state)
          return Menu(h, {
            key: id,
            props: {
              open: model.openMenu === id,
              items,
              side: "top",
              sideOffset: 4,
            },
            onEmit: {
              RequestedOpen: () =>
                TimerListMessage.RequestedOpenTimerMenu({ id }),
              RequestedClose: () => TimerListMessage.RequestedCloseTimerMenu(),
              Picked: ({ value }) =>
                TimerListMessage.PickedTimerMenuItem({ id, value }),
              Highlighted: () => undefined,
              RequestedQuery: () => undefined,
              Settled: () => undefined,
            },
            view: (menu) =>
              h.div(
                menu
                  .trigger({ element: h.button })
                  .attr(
                    "aria-label",
                    `Open timer menu for ${state.timer.label}`,
                  )
                  .class(
                    "relative flex h-14 w-14 items-center justify-center rounded-full bg-card shadow-lg ring-1 ring-border transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer",
                    "motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-50 motion-safe:duration-300 motion-safe:ease-spring",
                    completed ? "text-foreground" : "text-primary",
                  )
                  .children(
                    h.svg
                      .attrs({
                        width: String(RING_SIZE),
                        height: String(RING_SIZE),
                        role: "presentation",
                        "aria-hidden": "true",
                      })
                      .class("absolute inset-0 -rotate-90")
                      .children(
                        h.circle
                          .attrs({
                            cx: String(RING_SIZE / 2),
                            cy: String(RING_SIZE / 2),
                            r: String(ringRadius),
                            "stroke-width": String(RING_STROKE),
                            fill: "none",
                          })
                          .class("stroke-border"),
                        h.circle
                          .attrs({
                            cx: String(RING_SIZE / 2),
                            cy: String(RING_SIZE / 2),
                            r: String(ringRadius),
                            "stroke-width": String(RING_STROKE),
                            "stroke-linecap": "round",
                            fill: "none",
                            "stroke-dasharray": String(circumference),
                            "stroke-dashoffset": String(
                              circumference * (1 - state.progress),
                            ),
                          })
                          .class(
                            "transition-[stroke-dashoffset] duration-500 ease-linear",
                            completed
                              ? "animate-timer-pulse stroke-red-500"
                              : "stroke-primary",
                          ),
                      ),
                    h.span
                      .class("relative z-10 text-sm font-semibold")
                      .children(
                        completed ? "Done" : formatRemaining(state.remainingMs),
                      ),
                  ),
                menu
                  .positioner(h.div)
                  .class("z-50")
                  .children(
                    menu
                      .popup(h.div)
                      .class(
                        "w-52 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none motion-safe:transition-[opacity,scale] motion-safe:duration-150 data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95",
                      )
                      .children(
                        h.div
                          .class(
                            "px-2 py-1.5 text-sm font-semibold text-foreground",
                          )
                          .children(state.timer.label),
                        items.flatMap(({ value, label }) => {
                          const icon =
                            value === "dismiss"
                              ? Trash2
                              : value === "toggle"
                                ? state.status === "Paused"
                                  ? Play
                                  : Pause
                                : Plus
                          return [
                            ...(value === "toggle"
                              ? [
                                  h.div
                                    .key("separator")
                                    .attr("role", "separator")
                                    .class("-mx-1 my-1 h-px bg-border"),
                                ]
                              : []),
                            menu
                              .item({
                                element: h.div,
                                value,
                                closeOnClick: !value.startsWith("add-"),
                              })
                              .class(
                                itemClass,
                                value === "dismiss" &&
                                  "text-destructive data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive [&_svg]:text-destructive!",
                              )
                              .children(Icon(h, icon), label),
                          ]
                        }),
                      ),
                  ),
              ),
          })
        }),
        hiddenCount > 0 &&
          h.div
            .class(
              "flex h-12 min-w-12 items-center justify-center rounded-full bg-card text-xs font-semibold text-foreground shadow-lg ring-1 ring-border",
            )
            .children(`+${hiddenCount}`),
      )
  },
})

export const TimerList = TimerListNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ActiveTimers.layer,
      AddTimerDuration.layer,
      DismissTimer.layer,
      ToggleTimer.layer,
    ),
  ),
)
