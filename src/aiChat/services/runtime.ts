import * as Effect from "effect/Effect"
import { writeEvents } from "../../database/services/EventLog.ts"
import { AiMemoryEntryEvent } from "./Events.ts"
import { AiChatRepo } from "./Repo.ts"

// Kept apart from `AiChatService.ts` so Settings can clear memory without
// pulling in the chat.

// Removes the entries this device can see, so one saved concurrently on
// another device survives.
export const clearAiMemory = Effect.gen(function* () {
  const entries = yield* AiChatRepo.use((repo) => repo.memoryEntries)
  yield* writeEvents(
    entries.map((entry) => AiMemoryEntryEvent.remove({ id: entry.id })),
  )
})
