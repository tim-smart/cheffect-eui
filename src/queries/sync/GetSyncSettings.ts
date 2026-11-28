import { Query } from "@effect/ui"
import { Option, Redacted, Schema, Stream } from "effect"
import {
  defaultSyncServerUrl,
  identitySetting,
  serverUrlOf,
  syncEnabledSetting,
  syncServerImportsSetting,
  syncServerUrlSetting,
} from "../../database/services/EventLog.ts"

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
