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
import { ExportAdvised } from "#queries/sync/ExportAdvised"
import { SyncSettings } from "#queries/sync/GetSyncSettings"
import { Command, Component, UiSchema } from "@effect/ui"
import { AlertDialog } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { Effect, Layer, Redacted, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Download } from "lucide"
import type { AppServices } from "../../AppServices.ts"
import { exportAllData } from "../../settings/services/Settings.ts"
import { JoinTarget } from "../services/joinTarget.ts"
import { joinCollection } from "../services/sync.ts"

/**
 * Replaces everything on this device with the collection, then reloads into
 * it. It never completes: the page reloads, even when joining fails part way.
 */
export class JoinCollection extends Command.Service<JoinCollection>()(
  "sync/JoinCollection",
  { args: { target: JoinTarget } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<AppServices>(),
      (context) =>
        ({ target }) =>
          joinCollection({
            identity: Redacted.value(target.identity),
            serverUrl: target.serverUrl ?? undefined,
          }).pipe(Effect.provideContext(context)),
    ),
  )
}

/** Shares a file with everything on this device before joining replaces it */
export class ExportBeforeJoining extends Command.Service<ExportBeforeJoining>()(
  "sync/ExportBeforeJoining",
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<AppServices>(),
      (context) => () =>
        exportAllData.pipe(
          Effect.tapCause(Effect.logWarning),
          Effect.ignore,
          Effect.provideContext(context),
        ),
    ),
  )
}

export const JoinDialogMessage = UiSchema.TaggedEnum({
  RequestedCloseDialog: {},
  ClickedExport: {},
  ClickedJoin: {},
})

export const JoinDialogEvents = UiSchema.TaggedEnum({
  RequestedClose: {},
})

// The one way into another collection, whether from a share link or a pasted
// key. Joining replaces everything on this device; nothing is merged. The
// target stays while the dialog closes, so its text holds as it fades out.
export const JoinDialogNoDeps = Html.component({
  name: "JoinDialog",
  props: Schema.Struct({ target: JoinTarget, open: Schema.Boolean }),
  model: Schema.Struct({ joining: Schema.Boolean }),
  message: JoinDialogMessage,
  events: JoinDialogEvents,
  queries: {
    // Asked again each time the dialog opens
    exportAdvised: {
      query: ExportAdvised,
      args: ({ props }) => (props.open ? {} : undefined),
      restore: false,
    },
    sync: { query: SyncSettings, args: () => ({}), restore: false },
  },
  restore: false,
}).make({
  init: () => ({ joining: false }),
  update: {
    RequestedCloseDialog: ($) =>
      $.model.joining ? $.model : $.emit(JoinDialogEvents.RequestedClose()),
    ClickedExport: ($) => $.run(ExportBeforeJoining.make()),
    // Joining reloads the page, so `joining` never clears
    ClickedJoin: ($) =>
      $.model.joining
        ? $.model
        : $.evolve({ joining: true }).run(
            JoinCollection.make({ target: $.props.target }),
          ),
  },
  view: (h, model) => {
    const advised = h.queries.exportAdvised
    // Until it's known, offering the export is the safe answer
    const exportAdvised = AsyncResult.isSuccess(advised) ? advised.value : true
    const sync = h.queries.sync
    const hasServer =
      h.props.target.serverUrl !== null ||
      (AsyncResult.isSuccess(sync) && sync.value.serverUrl !== null)

    return AlertDialog(h, {
      props: { open: h.props.open },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => JoinDialogMessage.RequestedCloseDialog(),
        Settled: () => undefined,
      },
      view: (alertDialog) =>
        h.div.class("contents").children(
          alertDialog.portal(h.dialog)?.children(
            alertDialog.backdrop(h.div)?.class(dialogBackdropClass),
            alertDialog
              .viewport(h.div)
              .class(dialogViewportClass)
              .children(
                alertDialog
                  .popup(h.div)
                  .class(dialogPopupClass("sm:max-w-md"))
                  .children(
                    h.div
                      .class(dialogHeaderClass)
                      .children(
                        alertDialog
                          .title(h.h2)
                          .class(dialogTitleClass)
                          .children("Join this collection?"),
                        alertDialog
                          .description(h.p)
                          .class(dialogDescriptionClass)
                          .children(
                            "Everything on this device will be replaced by the shared collection: recipes, meal plans, menus, groceries and settings. Recipe imports in progress stop. Nothing is merged.",
                          ),
                      ),
                    exportAdvised &&
                      h.div
                        .class(
                          "rounded-md border border-border bg-muted/50 p-3 flex flex-col gap-2 text-sm",
                        )
                        .children(
                          h.p.children(
                            "Some of this device's data may not be on a sync server yet. Export it first to keep a copy.",
                          ),
                          h.button
                            .attr("type", "button")
                            .disabled(model.joining)
                            .class(
                              buttonClass(
                                { variant: "outline", size: "sm" },
                                "self-start",
                              ),
                            )
                            .on("click", JoinDialogMessage.ClickedExport())
                            .children(Icon(h, Download), "Export all data"),
                        ),
                    !hasServer &&
                      h.p
                        .class("text-sm text-muted-foreground")
                        .children(
                          "This device has no sync server yet. Add one in Settings to download the collection.",
                        ),
                    h.div.class(dialogFooterClass).children(
                      alertDialog
                        .initialFocus(alertDialog.close(h.button))
                        .disabled(model.joining)
                        .class(
                          buttonClass({ variant: "outline" }, "mt-2 sm:mt-0"),
                        )
                        .children("Cancel"),
                      h.button
                        .attr("type", "button")
                        .disabled(model.joining)
                        .class(buttonClass({ variant: "destructive" }))
                        .on("click", JoinDialogMessage.ClickedJoin())
                        .children(
                          model.joining ? "Joining…" : "Join and replace data",
                        ),
                    ),
                  ),
              ),
          ),
        ),
    })
  },
})

export const JoinDialog = JoinDialogNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ExportAdvised.layer,
      SyncSettings.layer,
      JoinCollection.layer,
      ExportBeforeJoining.layer,
    ),
  ),
)
