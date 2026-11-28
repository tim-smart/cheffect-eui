import { PendingJoinLink } from "@/queries/sync/PendingJoinLink"
import { JoinDialog } from "@/Sync/JoinDialog"
import { Component, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"

export const JoinLinkPromptMessage = UiSchema.TaggedEnum({
  RequestedCloseJoin: {},
})

// Offers to join the collection a share link points at. A link to the
// collection this device is already in does nothing.
export const JoinLinkPromptNoDeps = Html.component({
  name: "JoinLinkPrompt",
  model: Schema.Struct({ dismissed: Schema.Boolean }),
  message: JoinLinkPromptMessage,
  queries: {
    link: { query: PendingJoinLink, args: () => ({}), restore: false },
  },
}).make({
  init: () => ({ dismissed: false }),
  update: {
    RequestedCloseJoin: ($) => $.evolve({ dismissed: true }),
  },
  view: (h, model) => {
    const link = h.queries.link
    return h.div.class("contents").children(
      AsyncResult.isSuccess(link) &&
        link.value !== null &&
        JoinDialog(h, {
          props: { target: link.value, open: !model.dismissed },
          onEmit: {
            RequestedClose: () => JoinLinkPromptMessage.RequestedCloseJoin(),
          },
        }),
    )
  },
})

export const JoinLinkPrompt = JoinLinkPromptNoDeps.pipe(
  Component.provide(PendingJoinLink.layer),
)
