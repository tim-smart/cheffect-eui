import { Query } from "@effect/ui"
import { Schema, Stream } from "effect"
import type * as Prompt from "effect/ai/Prompt"
import {
  currentPrompt,
  isVisualMessage,
} from "../../aiChat/services/AiChatService.ts"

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
