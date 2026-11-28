import { Command, Query } from "@effect/ui"
import { Effect, Option, Redacted, Schema, Stream } from "effect"
import type { AppServices } from "@/AppServices"
import {
  defaultSyncServerUrl,
  identitySetting,
  serverUrlOf,
  syncEnabledSetting,
  syncServerImportsSetting,
  syncServerUrlSetting,
} from "@/EventLog"
import { toast } from "@/lib/toast"
import { exportAdvised, initialJoinLink, joinCollection } from "@/Sync/sync"
import { makeShareLink, type JoinRequest } from "@/Sync/ShareLink"

/**
 * A collection to join: its sync key, and the server it's on when a share
 * link said so. Without one the device keeps its own server.
 */
export const JoinTarget = Schema.Struct({
  identity: Schema.Redacted(Schema.String),
  serverUrl: Schema.NullOr(Schema.String),
})
export type JoinTarget = typeof JoinTarget.Type

export const joinTargetOf = (request: JoinRequest): JoinTarget => ({
  identity: Redacted.make(request.identity),
  serverUrl: Option.getOrNull(request.serverUrl),
})

export const SyncSettingsState = Schema.Struct({
  enabled: Schema.Boolean,
  /** The server URL as stored, empty when it isn't set */
  storedServerUrl: Schema.String,
  /** The server sync would use: the stored one, or the build's default */
  serverUrl: Schema.NullOr(Schema.String),
  /** The server a blank URL falls back to */
  defaultServerUrl: Schema.NullOr(Schema.String),
  imports: Schema.Boolean,
  identity: Schema.Redacted(Schema.String),
})
export type SyncSettingsState = typeof SyncSettingsState.Type

/** This device's sync settings and its sync key, kept in localStorage */
export class SyncSettings extends Query.StreamService<SyncSettings>()(
  "sync/SyncSettings",
  { success: SyncSettingsState },
) {
  static readonly layer = this.toLayer(() =>
    Stream.zipLatestAll(
      syncEnabledSetting.changes,
      syncServerUrlSetting.changes,
      syncServerImportsSetting.changes,
      identitySetting.changes,
    ).pipe(
      Stream.map(([enabled, url, imports, identity]) => ({
        enabled,
        storedServerUrl: Option.getOrElse(url, () => ""),
        serverUrl: Option.getOrNull(serverUrlOf(url)),
        defaultServerUrl: Option.getOrNull(defaultSyncServerUrl()),
        imports,
        identity: Redacted.make(identity),
      })),
    ),
  )
}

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

/**
 * Whether joining should offer an export first: unless sync is on,
 * connected, and has nothing left to upload, the device may hold the only
 * copy of something. Asked again each time the join dialog opens.
 */
export class ExportAdvised extends Query.Service<ExportAdvised>()(
  "sync/ExportAdvised",
  { success: Schema.Boolean, staleTime: 0 },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<AppServices>(),
      (context) => () =>
        exportAdvised.pipe(
          Effect.orElseSucceed(() => true),
          Effect.provideContext(context),
        ),
    ),
  )
}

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

/**
 * The collection the share link this page was opened with points at, unless
 * it's the one this device is already in.
 */
export class PendingJoinLink extends Query.StreamService<PendingJoinLink>()(
  "sync/PendingJoinLink",
  { success: Schema.NullOr(JoinTarget) },
) {
  static readonly layer = this.toLayer(() =>
    identitySetting.changes.pipe(
      Stream.map((identity) =>
        Option.match(initialJoinLink, {
          onNone: () => null,
          onSome: (request) =>
            request.identity === identity ? null : joinTargetOf(request),
        }),
      ),
    ),
  )
}
