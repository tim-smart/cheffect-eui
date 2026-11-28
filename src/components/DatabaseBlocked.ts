import { DatabaseBlockedState } from "@/queries/database/DatabaseBlockedState"
import { Component } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
// Shown while another Cheffect tab holds the database open on an older
// version, which blocks this tab's upgrade. Clears itself once the other tabs
// close and the upgrade goes through.
export const DatabaseBlockedNoDeps = Html.component({
  name: "DatabaseBlocked",
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    blocked: { query: DatabaseBlockedState, args: () => ({}), restore: false },
  },
  restore: false,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const blocked = h.queries.blocked
    return h.div
      .class("contents")
      .children(
        AsyncResult.isSuccess(blocked) &&
          blocked.value &&
          h.div
            .attr("role", "alert")
            .class(
              "bg-background fixed inset-0 z-50 flex flex-col items-center justify-center gap-2 p-6 text-center",
            )
            .children(
              h.h1
                .class("text-xl font-semibold")
                .children("Close other Cheffect tabs to finish updating"),
              h.p
                .class("text-muted-foreground max-w-sm")
                .children(
                  "This tab is waiting for the others to close. It will carry on by itself once they have.",
                ),
            ),
      )
  },
})

export const DatabaseBlocked = DatabaseBlockedNoDeps.pipe(
  Component.provide(DatabaseBlockedState.layer),
)
