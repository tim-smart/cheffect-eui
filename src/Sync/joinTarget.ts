import { type JoinRequest } from "@/Sync/ShareLink"
import { Option, Redacted, Schema } from "effect"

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
