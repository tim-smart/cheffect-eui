import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import {
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
  dialogViewportClass,
} from "#components/ui/dialog"
import {
  checkboxClass,
  inputClass,
  labelClass,
  switchClass,
  switchThumbClass,
  textareaClass,
} from "#components/ui/input"
import { SyncSettings as SyncSettingsQuery } from "#queries/sync/GetSyncSettings"
import { Command, Component, UiSchema } from "@effect/ui"
import { Checkbox, Dialog, Switch } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { Effect, Layer, Option, Redacted, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Check, Copy, Eye, EyeOff, Share2, X } from "lucide"
import {
  identitySetting,
  parseSyncServerUrl,
  serverUrlOf,
  syncEnabledSetting,
  syncServerImportsSetting,
  syncServerUrlSetting,
} from "../../database/services/EventLog.ts"
import { toast } from "../../toasts/services/toast.ts"
import { JoinTarget, joinTargetOf } from "../services/joinTarget.ts"
import { makeShareLink, parseJoinInput } from "../services/ShareLink.ts"
import { JoinDialog } from "./JoinDialog.ts"

const copy = (text: string, done: string) =>
  Effect.promise(() =>
    navigator.clipboard.writeText(text).then(
      () => {
        toast.success(done)
      },
      () => {
        toast.error("Couldn't copy to the clipboard.")
      },
    ),
  )
export class SetSyncEnabled extends Command.Service<SetSyncEnabled>()(
  "sync/SetSyncEnabled",
  { args: { enabled: Schema.Boolean } },
) {
  static readonly layer = this.toLayer(({ enabled }) =>
    syncEnabledSetting.set(enabled),
  )
}
/** Stores a server URL that `parseSyncServerUrl` accepted, or clears it */
export class SetSyncServerUrl extends Command.Service<SetSyncServerUrl>()(
  "sync/SetSyncServerUrl",
  { args: { url: Schema.NullOr(Schema.String) } },
) {
  static readonly layer = this.toLayer(({ url }) =>
    syncServerUrlSetting.set(Option.fromNullOr(url)),
  )
}
export class SetSyncServerImports extends Command.Service<SetSyncServerImports>()(
  "sync/SetSyncServerImports",
  { args: { enabled: Schema.Boolean } },
) {
  static readonly layer = this.toLayer(({ enabled }) =>
    syncServerImportsSetting.set(enabled),
  )
}
export class CopySyncKey extends Command.Service<CopySyncKey>()(
  "sync/CopySyncKey",
) {
  static readonly layer = this.toLayer(() =>
    Effect.suspend(() => copy(identitySetting.current(), "Sync key copied")),
  )
}
/**
 * Shares a link that joins this collection, through the share sheet where
 * there is one, or copies it.
 */
export class ShareSyncLink extends Command.Service<ShareSyncLink>()(
  "sync/ShareSyncLink",
) {
  static readonly layer = this.toLayer(() =>
    Effect.suspend(() => {
      const identity = identitySetting.current()
      const serverUrl = serverUrlOf(syncServerUrlSetting.current())
      if (identity === "" || Option.isNone(serverUrl)) return Effect.void
      const url = makeShareLink({
        appUrl: window.location.href,
        identity,
        serverUrl: serverUrl.value,
      })
      return typeof navigator.share === "function"
        ? Effect.promise(() =>
            navigator
              .share({ title: "Join my Cheffect recipes", url })
              .catch(() => {}),
          )
        : copy(url, "Share link copied")
    }),
  )
}

export const SyncSettingsMessage = UiSchema.TaggedEnum({
  ToggledSyncEnabled: { checked: Schema.Boolean },
  UpdatedServerUrl: { text: Schema.String },
  RequestedSaveServerUrl: {},
  ToggledServerImports: { checked: Schema.Boolean },
  ClickedRevealKey: {},
  ClickedCopyKey: {},
  ClickedShare: {},
  RequestedOpenJoinInput: {},
  RequestedCloseJoinInput: {},
  UpdatedJoinInput: { text: Schema.Redacted(Schema.String) },
  SubmittedJoinInput: {},
  RequestedCloseJoin: {},
})

// Controls Enable Sync, the server URL, whether imports use it, the sync key
// and joining another collection. Changing the server or toggling sync takes
// effect without a reload: the remote follows the settings, and a new server
// receives this device's whole journal on its first connection.
//
// The Model holds the sync key a user pastes, so it's Redacted, which keeps
// this component out of history.
export const SyncSettingsNoDeps = Html.component({
  name: "SyncSettings",
  model: Schema.Struct({
    // What's typed into the server field; null until it's edited
    serverDraft: Schema.NullOr(Schema.String),
    serverInvalid: Schema.Boolean,
    keyRevealed: Schema.Boolean,
    joinInputOpen: Schema.Boolean,
    joinInput: Schema.Redacted(Schema.String),
    joinInputInvalid: Schema.Boolean,
    // Stays after the join dialog closes, so its text holds as it fades out
    joinTarget: Schema.NullOr(JoinTarget),
    joinOpen: Schema.Boolean,
  }),
  message: SyncSettingsMessage,
  queries: {
    sync: { query: SyncSettingsQuery, args: () => ({}), restore: false },
  },
}).make({
  init: () => ({
    serverDraft: null,
    serverInvalid: false,
    keyRevealed: false,
    joinInputOpen: false,
    joinInput: Redacted.make(""),
    joinInputInvalid: false,
    joinTarget: null,
    joinOpen: false,
  }),
  update: {
    ToggledSyncEnabled: ($, { checked }) =>
      $.run(SetSyncEnabled.make({ enabled: checked })),
    UpdatedServerUrl: ($, { text }) =>
      $.evolve({ serverDraft: text, serverInvalid: false }),
    RequestedSaveServerUrl: ($) => {
      const draft = $.model.serverDraft
      if (draft === null) return $.model
      if (draft.trim() === "") {
        return $.evolve({ serverDraft: null, serverInvalid: false }).run(
          SetSyncServerUrl.make({ url: null }),
        )
      }
      return Option.match(parseSyncServerUrl(draft), {
        onNone: () => $.evolve({ serverInvalid: true }),
        onSome: (url) =>
          $.evolve({ serverDraft: null, serverInvalid: false }).run(
            SetSyncServerUrl.make({ url }),
          ),
      })
    },
    ToggledServerImports: ($, { checked }) =>
      $.run(SetSyncServerImports.make({ enabled: checked })),
    ClickedRevealKey: ($) => $.evolve({ keyRevealed: (shown) => !shown }),
    ClickedCopyKey: ($) => $.run(CopySyncKey.make()),
    ClickedShare: ($) => $.run(ShareSyncLink.make()),
    RequestedOpenJoinInput: ($) => $.evolve({ joinInputOpen: true }),
    RequestedCloseJoinInput: ($) =>
      $.evolve({
        joinInputOpen: false,
        joinInput: Redacted.make(""),
        joinInputInvalid: false,
      }),
    UpdatedJoinInput: ($, { text }) =>
      $.evolve({ joinInput: text, joinInputInvalid: false }),
    SubmittedJoinInput: ($) =>
      Option.match(parseJoinInput(Redacted.value($.model.joinInput)), {
        onNone: () => $.evolve({ joinInputInvalid: true }),
        onSome: (request) =>
          $.evolve({
            joinInputOpen: false,
            joinInput: Redacted.make(""),
            joinInputInvalid: false,
            joinTarget: joinTargetOf(request),
            joinOpen: true,
          }),
      }),
    RequestedCloseJoin: ($) => $.evolve({ joinOpen: false }),
  },
  view: (h, model) => {
    const result = h.queries.sync
    const sync = AsyncResult.isSuccess(result) ? result.value : undefined
    const hasServer = sync?.serverUrl != null
    const identity = sync === undefined ? "" : Redacted.value(sync.identity)
    const serverValue = model.serverDraft ?? sync?.storedServerUrl ?? ""
    const joinInput = Redacted.value(model.joinInput)

    const enableSync = h.div.class("flex flex-col gap-2").children(
      h.label
        .attr("for", "syncEnabled")
        .class(labelClass())
        .children("Enable sync"),
      Switch(h, {
        props: {
          checked: sync !== undefined && sync.enabled && hasServer,
          disabled: !hasServer,
        },
        onToggle: ({ checked }) =>
          SyncSettingsMessage.ToggledSyncEnabled({ checked }),
        view: (parts) =>
          parts
            .root(h.button.attr("id", "syncEnabled").class(switchClass()))
            .children(parts.thumb(h.span.class(switchThumbClass))),
      }),
    )

    const serverUrl = h.form
      .attr("novalidate", "")
      .class("flex flex-col gap-2")
      .on("submit", SyncSettingsMessage.RequestedSaveServerUrl())
      .children(
        h.label
          .attr("for", "syncServerUrl")
          .class(labelClass())
          .children("Sync server"),
        h.input
          .attrs({
            id: "syncServerUrl",
            type: "url",
            inputmode: "url",
            autocomplete: "off",
            spellcheck: "false",
            placeholder: sync?.defaultServerUrl ?? "wss://host/sync",
            "aria-invalid": model.serverInvalid ? "true" : undefined,
            "aria-describedby": "syncServerUrlHint",
          })
          .class(inputClass())
          .value(serverValue)
          .on("input", ({ value }) =>
            SyncSettingsMessage.UpdatedServerUrl({ text: value }),
          )
          .on("blur", SyncSettingsMessage.RequestedSaveServerUrl()),
        (model.serverInvalid || sync?.defaultServerUrl != null) &&
          h.p
            .attr("id", "syncServerUrlHint")
            .class(
              model.serverInvalid
                ? "text-sm text-destructive"
                : "text-sm text-muted-foreground",
            )
            .children(
              model.serverInvalid
                ? "Enter an address starting with wss://, ws://, https:// or http://."
                : "Leave blank to sync with the server this app is served from.",
            ),
      )

    const serverImports = Checkbox(h, {
      props: { checked: sync?.imports === true, id: "syncServerImports" },
      onEmit: {
        Toggled: ({ checked }) =>
          SyncSettingsMessage.ToggledServerImports({ checked }),
      },
      view: (checkbox) =>
        h.div
          .class("flex items-center gap-2")
          .children(
            checkbox
              .root(h.button.class(checkboxClass()))
              .children(
                checkbox
                  .indicator(
                    h.span.class(
                      "flex items-center justify-center text-current motion-safe:animate-tick-pop data-[unchecked]:hidden",
                    ),
                  )
                  .children(Icon(h, Check, { class: "size-3.5" })),
              ),
            h.label
              .attr("for", "syncServerImports")
              .class(labelClass())
              .children("Use this server for recipe imports"),
          ),
    })

    const syncKey = h.div.class("flex flex-col gap-2").children(
      h.label.attr("for", "syncKey").class(labelClass()).children("Sync key"),
      h.div
        .class(
          "border-input bg-card dark:bg-black/40 inset-shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:inset-shadow-none dark:shadow-[inset_0_1px_3px_rgb(0_0_0/0.6),inset_0_-1px_0_rgb(255_255_255/0.07)] relative flex h-9 w-full items-center rounded-md border outline-none transition-[color,box-shadow,background-color] has-[input:focus-visible]:ring-ring has-[input:focus-visible]:ring-1",
        )
        .children(
          h.input
            .attrs({
              id: "syncKey",
              readonly: "",
              type: model.keyRevealed ? "text" : "password",
              "aria-describedby": "syncKeyWarning",
            })
            .value(identity)
            .class(
              "flex-1 min-w-0 h-full rounded-none border-0 bg-transparent pl-3 pr-2 font-mono text-xs shadow-none outline-none",
            ),
          h.div
            .class("order-last flex items-center pr-3 mr-[-0.4rem]")
            .children(
              h.button
                .attrs({
                  type: "button",
                  "aria-label": model.keyRevealed
                    ? "Hide sync key"
                    : "Show sync key",
                  "aria-pressed": model.keyRevealed ? "true" : "false",
                })
                .class(
                  buttonClass(
                    { variant: "ghost" },
                    "size-6 rounded-[calc(var(--radius)-5px)] p-0 text-muted-foreground [&_svg]:size-3.5",
                  ),
                )
                .on("click", SyncSettingsMessage.ClickedRevealKey())
                .children(Icon(h, model.keyRevealed ? EyeOff : Eye)),
            ),
        ),
      h.p
        .attr("id", "syncKeyWarning")
        .class("text-sm text-muted-foreground")
        .children("Anyone with this key can read and change all your data."),
      h.div.class("flex gap-2").children(
        h.button
          .attr("type", "button")
          .disabled(identity === "")
          .class(buttonClass({ variant: "outline", size: "sm" }))
          .on("click", SyncSettingsMessage.ClickedCopyKey())
          .children(Icon(h, Copy), "Copy"),
        h.button
          .attr("type", "button")
          .attr(
            "title",
            hasServer ? undefined : "Enter a sync server URL first",
          )
          .disabled(identity === "" || !hasServer)
          .class(buttonClass({ variant: "outline", size: "sm" }))
          .on("click", SyncSettingsMessage.ClickedShare())
          .children(Icon(h, Share2), "Share"),
      ),
    )

    const joinAnother = Dialog(h, {
      key: "join-input",
      props: { open: model.joinInputOpen },
      onEmit: {
        RequestedOpen: () => SyncSettingsMessage.RequestedOpenJoinInput(),
        RequestedClose: () => SyncSettingsMessage.RequestedCloseJoinInput(),
        Settled: () => undefined,
      },
      view: (dialog) =>
        h.div.class("contents").children(
          dialog
            .trigger(h.button)
            .class(buttonClass({ variant: "secondary" }, "mr-auto"))
            .children("Join another collection…"),
          dialog.portal(h.dialog)?.children(
            dialog.backdrop(h.div)?.class(dialogBackdropClass),
            dialog
              .viewport(h.div)
              .class(dialogViewportClass)
              .children(
                dialog
                  .popup(h.div)
                  .class(dialogPopupClass("sm:max-w-md"))
                  .children(
                    h.form
                      .attr("novalidate", "")
                      .class("flex flex-col gap-4")
                      .on("submit", SyncSettingsMessage.SubmittedJoinInput())
                      .children(
                        h.div
                          .class(dialogHeaderClass)
                          .children(
                            dialog
                              .title(h.h2)
                              .class(dialogTitleClass)
                              .children("Join another collection"),
                            dialog
                              .description(h.p)
                              .class(dialogDescriptionClass)
                              .children(
                                "Paste a share link or a sync key from another device.",
                              ),
                          ),
                        h.div.class("flex flex-col gap-2").children(
                          h.label
                            .attr("for", "joinInput")
                            .class("sr-only")
                            .children("Share link or sync key"),
                          h.textarea
                            .attrs({
                              id: "joinInput",
                              rows: "4",
                              autocomplete: "off",
                              spellcheck: "false",
                              "aria-invalid": model.joinInputInvalid
                                ? "true"
                                : undefined,
                              "aria-describedby": model.joinInputInvalid
                                ? "joinInputError"
                                : undefined,
                            })
                            .class(textareaClass("font-mono text-xs break-all"))
                            .value(joinInput)
                            .on("input", ({ value }) =>
                              SyncSettingsMessage.UpdatedJoinInput({
                                text: Redacted.make(value),
                              }),
                            ),
                          model.joinInputInvalid &&
                            h.p
                              .attr("id", "joinInputError")
                              .class("text-sm text-destructive")
                              .children(
                                "That isn't a share link or a sync key.",
                              ),
                        ),
                        h.div.class(dialogFooterClass).children(
                          h.button
                            .attr("type", "submit")
                            .disabled(joinInput.trim() === "")
                            .class(buttonClass())
                            .children("Continue"),
                        ),
                      ),
                    dialog
                      .close(h.button)
                      .attr("aria-label", "Close")
                      .class(
                        "absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 cursor-pointer",
                      )
                      .children(Icon(h, X, { class: "h-4 w-4" })),
                  ),
              ),
          ),
        ),
    })

    return h.div.class("contents").children(
      enableSync,
      serverUrl,
      serverImports,
      syncKey,
      joinAnother,
      model.joinTarget !== null &&
        JoinDialog(h, {
          props: { target: model.joinTarget, open: model.joinOpen },
          onEmit: {
            RequestedClose: () => SyncSettingsMessage.RequestedCloseJoin(),
          },
        }),
    )
  },
})

export const SyncSettings = SyncSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      SyncSettingsQuery.layer,
      SetSyncEnabled.layer,
      SetSyncServerUrl.layer,
      SetSyncServerImports.layer,
      CopySyncKey.layer,
      ShareSyncLink.layer,
    ),
  ),
)
