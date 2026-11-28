import { Query } from "@effect/ui"
import { Effect, Schema, Stream } from "effect"
import { isAiEnabledChanges } from "../../ai/services/AiHelpers.ts"
import {
  isInactiveChanges,
  lastActive,
} from "../../aiChat/services/AiChatService.ts"
import type { SettingsRepo } from "../../settings/services/Repo.ts"

/**
 * Whether the chat can be used, which needs an OpenAI API key, and whether it
 * has gone inactive, with when it was last used.
 */
export class AiChatStatus extends Query.StreamService<AiChatStatus>()(
  "aiChat/AiChatStatus",
  {
    success: Schema.Struct({
      enabled: Schema.Boolean,
      inactive: Schema.Boolean,
      lastActive: Schema.UndefinedOr(Schema.Finite),
    }),
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<SettingsRepo>(),
      (context) => () =>
        Stream.zipLatestAll(
          isAiEnabledChanges.pipe(Stream.orDie, Stream.provideContext(context)),
          isInactiveChanges,
          lastActive.changes,
        ).pipe(
          Stream.map(([enabled, inactive, lastActive]) => ({
            enabled,
            inactive,
            lastActive,
          })),
        ),
    ),
  )
}
