import { Command, Query, Router } from "@effect/ui"
import { Effect, Queue, Schema, Stream } from "effect"
import type * as Prompt from "effect/ai/Prompt"
import { attachmentType } from "@/AiChat/Attachments"
import {
  AiChatSession,
  currentPrompt,
  isInactiveChanges,
  isVisualMessage,
  lastActive,
} from "@/AiChat/AiChatService"
import { groceryCurrentList } from "@/Groceries/currentList"
import * as Cell from "@/lib/Cell"
import { toast } from "@/lib/toast"
import type { SettingsRepo } from "@/Settings/Repo"
import { isAiEnabledChanges } from "@/services/AiHelpers"

// -----------------------------------------------------------------------------
// The conversation
// -----------------------------------------------------------------------------

export const ToolResult = Schema.Struct({
  isFailure: Schema.Boolean,
  result: Schema.Unknown,
})

/** A tool call as the chat shows it, with its result once it has one */
export const ToolCall = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** Missing for provider-executed tools, which only report a result */
  params: Schema.Unknown,
  result: Schema.UndefinedOr(ToolResult),
})
export type ToolCall = typeof ToolCall.Type

export const ChatText = Schema.TaggedStruct("Text", {
  role: Schema.Literals(["user", "assistant"]),
  texts: Schema.Array(Schema.String),
})

export const ChatTools = Schema.TaggedStruct("Tools", {
  calls: Schema.Array(ToolCall),
})

/** One thing the chat shows: a text bubble or a run of tool calls */
export const ChatItem = Schema.Union([ChatText, ChatTools])
export type ChatItem = typeof ChatItem.Type

/**
 * What the chat shows, in order: text bubbles and runs of tool calls. A tool
 * call is shown where the assistant made it, with its result attached once
 * the tool message carrying it arrives, so a call still running has its place
 * before the result exists. Consecutive calls, even across messages, form one
 * run. Provider-executed tools (web search) only report a result, which
 * stands in for the call.
 */
const chatItems = (
  messages: ReadonlyArray<Prompt.Message>,
): ReadonlyArray<ChatItem> => {
  const results = new Map<string, Prompt.ToolResultPart>()
  const calls = new Set<string>()
  for (const message of messages) {
    if (message.role === "system") continue
    for (const part of message.content) {
      if (part.type === "tool-result") results.set(part.id, part)
      else if (part.type === "tool-call") calls.add(part.id)
    }
  }
  const items: Array<ChatItem> = []
  const toolResult = (part: Prompt.ToolResultPart | undefined) =>
    part === undefined
      ? undefined
      : { isFailure: part.isFailure, result: part.result }
  const addCall = (call: ToolCall) => {
    const last = items.at(-1)
    if (last?._tag === "Tools") {
      items[items.length - 1] = ChatTools.make({
        calls: [...last.calls, call],
      })
    } else {
      items.push(ChatTools.make({ calls: [call] }))
    }
  }
  for (const message of messages.filter(isVisualMessage)) {
    let texts: Array<string> | undefined
    for (const part of message.content) {
      if (part.type === "text" && message.role !== "tool") {
        // `make` copies the texts, so a run of them replaces the item
        texts = texts === undefined ? [part.text] : [...texts, part.text]
        const item = ChatText.make({ role: message.role, texts })
        if (texts.length === 1) items.push(item)
        else items[items.length - 1] = item
      } else if (part.type === "tool-call") {
        texts = undefined
        addCall({
          id: part.id,
          name: part.name,
          params: part.params,
          result: toolResult(results.get(part.id)),
        })
      } else if (part.type === "tool-result" && !calls.has(part.id)) {
        texts = undefined
        addCall({
          id: part.id,
          name: part.name,
          params: undefined,
          result: toolResult(part),
        })
      }
    }
  }
  return items
}

/**
 * The conversation as the chat shows it, the reply streaming in included.
 * `messageCount` changes when a message is added, so the chat can scroll to
 * it.
 */
export class AiChatConversation extends Query.StreamService<AiChatConversation>()(
  "aiChat/AiChatConversation",
  {
    success: Schema.Struct({
      messageCount: Schema.Finite,
      items: Schema.Array(ChatItem),
    }),
  },
) {
  static readonly layer = this.toLayer(() =>
    currentPrompt.changes.pipe(
      Stream.map((prompt) => ({
        messageCount: prompt.content.length,
        items: chatItems(prompt.content),
      })),
    ),
  )
}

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

// -----------------------------------------------------------------------------
// Attachments
// -----------------------------------------------------------------------------

interface Attachment {
  readonly file: File
  /** An object URL to preview an image with */
  readonly previewUrl: string | undefined
}

// The files waiting to go with the next message. `File`s aren't plain data,
// so they wait here rather than in the chat's Model.
const attachments: Cell.Cell<ReadonlyArray<Attachment>> = Cell.of<
  ReadonlyArray<Attachment>
>([])

const revoke = (attachment: Attachment) => {
  if (attachment.previewUrl !== undefined) {
    URL.revokeObjectURL(attachment.previewUrl)
  }
}

export const AttachmentEntry = Schema.Struct({
  name: Schema.String,
  previewUrl: Schema.UndefinedOr(Schema.String),
})

/** The files waiting to go with the next message */
export class AiChatAttachments extends Query.StreamService<AiChatAttachments>()(
  "aiChat/AiChatAttachments",
  { success: Schema.Array(AttachmentEntry) },
) {
  static readonly layer = this.toLayer(() =>
    attachments.changes.pipe(
      Stream.map((list) =>
        list.map(({ file, previewUrl }) => ({ name: file.name, previewUrl })),
      ),
    ),
  )
}

/**
 * Adds files to the next message. Files the model can't read are left out
 * with a toast, and a file with the name of one already attached is skipped.
 */
export class AttachAiChatFiles extends Command.Service<AttachAiChatFiles>()(
  "aiChat/AttachAiChatFiles",
  { args: { files: Schema.Array(Schema.instanceOf(File)) } },
) {
  static readonly layer = this.toLayer(({ files }) =>
    Effect.sync(() => {
      const unsupported = files.filter((f) => attachmentType(f) === undefined)
      if (unsupported.length > 0) {
        toast.error(
          `Can't attach ${unsupported.map((f) => f.name).join(", ")}`,
          {
            description:
              "Attach images (PNG, JPEG, WebP, GIF), PDFs, or text, Markdown, CSV or JSON files.",
          },
        )
      }
      const supported = files.filter((f) => attachmentType(f) !== undefined)
      if (supported.length === 0) return
      attachments.update((current) => {
        const names = new Set(current.map(({ file }) => file.name))
        const added: Array<Attachment> = []
        for (const file of supported) {
          if (names.has(file.name)) continue
          names.add(file.name)
          added.push({
            file,
            previewUrl: file.type.startsWith("image/")
              ? URL.createObjectURL(file)
              : undefined,
          })
        }
        return [...current, ...added]
      })
    }),
  )
}

export class RemoveAiChatAttachment extends Command.Service<RemoveAiChatAttachment>()(
  "aiChat/RemoveAiChatAttachment",
  { args: { name: Schema.String } },
) {
  static readonly layer = this.toLayer(({ name }) =>
    Effect.sync(() =>
      attachments.update((current) =>
        current.filter((attachment) => {
          if (attachment.file.name !== name) return true
          revoke(attachment)
          return false
        }),
      ),
    ),
  )
}

// -----------------------------------------------------------------------------
// Sending
// -----------------------------------------------------------------------------

const takeAttachments = Effect.sync(() => {
  const taken = attachments.get()
  attachments.set([])
  taken.forEach(revoke)
  if (taken.length === 0) return null
  const transfer = new DataTransfer()
  taken.forEach(({ file }) => transfer.items.add(file))
  return transfer.files
})

/**
 * Sends a message with the files waiting to go with it, and streams the
 * reply into the conversation. A new message stops the reply still coming,
 * as `Command.interrupt` does.
 */
export class SendAiChatMessage extends Command.Service<SendAiChatMessage>()(
  "aiChat/SendAiChatMessage",
  { args: { text: Schema.String }, mode: "switch" },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const session = yield* AiChatSession
      return ({ text }) =>
        takeAttachments.pipe(
          Effect.flatMap((files) => session.send({ text, files })),
          Effect.catchCause(Effect.logError),
        )
    }),
  )
}

/** Clears the conversation on this device and the ones it syncs with */
export class ClearAiChat extends Command.Service<ClearAiChat>()(
  "aiChat/ClearAiChat",
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const session = yield* AiChatSession
      return () => session.clear.pipe(Effect.catchCause(Effect.logError))
    }),
  )
}

/** Brings an inactive chat back, so the next message continues it */
export class ResumeAiChat extends Command.Service<ResumeAiChat>()(
  "aiChat/ResumeAiChat",
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const session = yield* AiChatSession
      return () => session.resume.pipe(Effect.catchCause(Effect.logError))
    }),
  )
}

/**
 * Opens a link from the chat in the app. The groceries page shows whichever
 * list this device last chose, so a link that names a list chooses it first.
 */
export class OpenAiChatLink extends Command.Service<OpenAiChatLink>()(
  "aiChat/OpenAiChatLink",
  { args: { href: Schema.String } },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const router = yield* Router.Router
      return ({ href }) =>
        Effect.gen(function* () {
          const url = new URL(href, window.location.origin)
          if (url.pathname === "/groceries" && url.searchParams.has("list")) {
            yield* groceryCurrentList.set(url.searchParams.get("list") || null)
          }
          yield* router.navigate(url.pathname)
        })
    }),
  )
}

// -----------------------------------------------------------------------------
// Closing from elsewhere
// -----------------------------------------------------------------------------

const closeListeners = new Set<() => void>()

/** Every request from elsewhere in the app to close the chat */
export const closeRequests: Stream.Stream<void> = Stream.callback<void>(
  (queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listener = () => Queue.offerUnsafe(queue, undefined)
        closeListeners.add(listener)
        return listener
      }),
      (listener) => Effect.sync(() => closeListeners.delete(listener)),
    ),
)

/**
 * Closes the chat, keeping its draft and conversation, such as when the quick
 * search opens a page the chat would cover.
 */
export class CloseAiChat extends Command.Service<CloseAiChat>()(
  "aiChat/CloseAiChat",
) {
  static readonly layer = this.toLayer(() =>
    Effect.sync(() => closeListeners.forEach((listener) => listener())),
  )
}
