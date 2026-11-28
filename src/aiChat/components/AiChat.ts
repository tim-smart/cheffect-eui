import { Icon } from "#components/Icon"
import { buttonClass } from "#components/ui/button"
import { AiChatAttachments } from "#queries/aiChat/AiChatAttachments"
import type { ChatItem } from "#queries/aiChat/AiChatConversation"
import { AiChatConversation } from "#queries/aiChat/AiChatConversation"
import { AiChatStatus } from "#queries/aiChat/AiChatStatus"
import {
  Command,
  Component,
  Mount,
  Router,
  Subscription,
  UiSchema,
} from "@effect/ui"
import { Html, HtmlCommand, HtmlSubscription } from "@effect/ui/html"
import { Effect, Layer, Queue, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  ChevronDown,
  Eraser,
  FileText,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  Paperclip,
  RotateCcw,
  Send,
  Square,
  X,
} from "lucide"
import { groceryCurrentList } from "../../groceries/services/currentList.ts"
import { AppRoute } from "../../routes.ts"
import { TimerList } from "../../timers/components/TimerList.ts"
import { toast } from "../../toasts/services/toast.ts"
import { AiChatSession } from "../services/AiChatService.ts"
import {
  accept,
  type Attachment,
  attachments,
  attachmentType,
  pastedImages,
  revoke,
} from "../services/Attachments.ts"
import {
  chatEntryPopped,
  leaveChatEntry,
  pushChatEntry,
} from "../services/chatHistory.ts"
import { closeRequests } from "../services/closeRequests.ts"
import { ChatMarkdown } from "./MarkdownView.ts"
import { ToolActivityList } from "./ToolActivity.ts"

// -----------------------------------------------------------------------------
// Attachments
// -----------------------------------------------------------------------------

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
/** Pushes the chat's history entry, so Back closes it */
export class PushChatEntry extends Command.Service<PushChatEntry>()(
  "aiChat/PushChatEntry",
) {
  static readonly layer = this.toLayer(Effect.succeed(() => pushChatEntry))
}
/** Leaves the chat's history entry as it closes, stepping back over it */
export class LeaveChatEntry extends Command.Service<LeaveChatEntry>()(
  "aiChat/LeaveChatEntry",
  { args: { back: Schema.Boolean } },
) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ back }) => leaveChatEntry({ back })),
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

// ⌘J on Apple keyboards and Ctrl+J elsewhere opens and closes the chat, where
// other apps put their assistant. In Chrome and Edge on Windows and Linux
// this takes Ctrl+J from Downloads while the app has focus
const isApple =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/.test(navigator.userAgent)
const toggleShortcut = isApple ? "⌘J" : "Ctrl+J"
const toggleKeyShortcuts = isApple ? "Meta+J" : "Control+J"

const ChatInput = Html.ref("ChatInput", "textarea")
const ChatFileInput = Html.ref("ChatFileInput", "input")

const tips = [
  { title: "Create a recipe", prompt: "Create a recipe for " },
  { title: "What's for dinner?", prompt: "What's for dinner?" },
  { title: "Remember allergies", prompt: "Remember someone is allergic to " },
  {
    title: "Adjust this recipe",
    prompt: "I would like to change this recipe to ",
  },
  { title: "Create meal plan", prompt: "Create a meal plan for " },
  { title: "Grocery list", prompt: "Add these items to my grocery list: " },
]

const Files = Schema.Array(Schema.instanceOf(File))

export const AiChatMessage = UiSchema.TaggedEnum({
  ClickedOpen: {},
  PressedToggleShortcut: { repeat: Schema.Boolean },
  ClickedMinimize: {},
  ClickedOverlay: {},
  RequestedClose: {},
  ClickedMaximize: {},
  ClickedRestoreSize: {},
  UpdatedDraft: { value: Schema.String },
  PressedEnter: {},
  SubmittedMessage: {},
  ClickedStop: {},
  ClickedTip: { prompt: Schema.String },
  ClickedClear: {},
  ClickedAttach: {},
  ChoseFiles: { files: Files },
  PastedImages: { files: Files },
  ClickedRemoveAttachment: { name: Schema.String },
  ClickedResume: {},
  ToggledToolCall: { id: Schema.String },
  ClickedLink: { href: Schema.String },
  ClickedHideKeyboard: {},
  PoppedChatEntry: {},
})
type AiChatMessage = typeof AiChatMessage.Type

export const AiChatModel = Schema.Struct({
  open: Schema.Boolean,
  // Minimizing puts focus back where it was before the chat opened; closing
  // for a link or a tap beside the sheet leaves it to the page
  returnFocus: Schema.Boolean,
  maximized: Schema.Boolean,
  draft: Schema.String,
  expandedToolCalls: Schema.Array(Schema.String),
})
type AiChatModel = typeof AiChatModel.Type

const focusInput = HtmlCommand.Focus.make({ ref: ChatInput }).pipe(
  Command.asNoop,
)

const AiChatNoDeps = Html.component({
  name: "AiChat",
  model: AiChatModel,
  message: AiChatMessage,
  queries: {
    status: { query: AiChatStatus, args: () => ({}), restore: false },
    conversation: {
      query: AiChatConversation,
      args: () => ({}),
      restore: false,
    },
    attachments: {
      query: AiChatAttachments,
      args: () => ({}),
      restore: false,
    },
  },
  // The chat belongs to the app, not to a page, so Back never reopens it
  restore: false,
}).make({
  init: () => ({
    open: false,
    returnFocus: false,
    maximized: false,
    draft: "",
    expandedToolCalls: [],
  }),
  update: ($, message) => {
    // Without an API key there's no chat yet: the button leads to the
    // settings, where the key goes
    const open = () =>
      AsyncResult.isSuccess($.queries.status) && !$.queries.status.value.enabled
        ? $.run(Router.push(AppRoute, AppRoute.Settings()).pipe(Command.asNoop))
        : $.evolve({ open: true }).run(focusInput).run(PushChatEntry.make())
    // Closing steps back over the chat's history entry
    const close = (returnFocus: boolean) =>
      $.evolve({ open: false, returnFocus }).run(
        LeaveChatEntry.make({ back: true }),
      )
    const minimize = () => close(true)
    const send = () => {
      const text = $.model.draft.trim()
      if (text === "") return $.model
      return $.evolve({ draft: "" }).run(SendAiChatMessage.make({ text }))
    }
    return AiChatMessage.match(message, {
      ClickedOpen: open,
      PressedToggleShortcut: ({ repeat }) =>
        repeat ? $.model : $.model.open ? minimize() : open(),
      ClickedMinimize: minimize,
      ClickedOverlay: () => close(false),
      // Closed for a page opened elsewhere, which takes the chat's entry
      RequestedClose: () =>
        $.evolve({ open: false, returnFocus: false }).run(
          LeaveChatEntry.make({ back: false }),
        ),
      ClickedMaximize: () => $.evolve({ maximized: true }),
      ClickedRestoreSize: () => $.evolve({ maximized: false }),
      UpdatedDraft: ({ value }) => $.evolve({ draft: value }),
      PressedEnter: send,
      SubmittedMessage: send,
      ClickedStop: () => $.run(Command.interrupt(SendAiChatMessage)),
      ClickedTip: ({ prompt }) => $.evolve({ draft: prompt }).run(focusInput),
      ClickedClear: () =>
        $.evolve({ expandedToolCalls: [] })
          .run(ClearAiChat.make())
          .run(focusInput),
      ClickedAttach: () =>
        $.run(
          HtmlCommand.ShowPicker.make({ ref: ChatFileInput }).pipe(
            Command.asNoop,
          ),
        ),
      ChoseFiles: ({ files }) => $.run(AttachAiChatFiles.make({ files })),
      PastedImages: ({ files }) => $.run(AttachAiChatFiles.make({ files })),
      ClickedRemoveAttachment: ({ name }) =>
        $.run(RemoveAiChatAttachment.make({ name })),
      ClickedResume: () => $.run(ResumeAiChat.make()).run(focusInput),
      ToggledToolCall: ({ id }) =>
        $.evolve({
          expandedToolCalls: (ids) =>
            ids.includes(id) ? ids.filter((open) => open !== id) : [...ids, id],
        }),
      // The link's page replaces the chat's entry
      ClickedLink: ({ href }) =>
        $.evolve({ open: false, returnFocus: false })
          .run(LeaveChatEntry.make({ back: false }))
          .run(OpenAiChatLink.make({ href })),
      ClickedHideKeyboard: () =>
        $.run(HtmlCommand.Blur.make({ ref: ChatInput }).pipe(Command.asNoop)),
      // Back closed the chat and stays on the page
      PoppedChatEntry: () => $.evolve({ open: false, returnFocus: true }),
    })
  },
  subscriptions: ({ model }) => [
    // The shortcut works from anywhere, the message field included: it needs
    // the modifier, so it never takes a key that would type text. Not with
    // Shift, which is the browsers' developer tools, or Alt, as AltGr is
    // Ctrl+Alt on Windows. A dialog keeps the key, since the chat can't take
    // focus from it
    HtmlSubscription.onDocument(
      "keydown",
      ({ key, meta, ctrl, alt, shift, modal, repeat }) =>
        (key === "j" || key === "J") &&
        (isApple ? meta && !ctrl : ctrl && !meta) &&
        !alt &&
        !shift &&
        !modal
          ? AiChatMessage.PressedToggleShortcut({ repeat })
          : undefined,
      { preventDefault: true },
    ),
    model.open &&
      Subscription.make(
        "chatEntryPopped",
        chatEntryPopped.pipe(Stream.map(() => AiChatMessage.PoppedChatEntry())),
      ),
    model.open &&
      Subscription.make(
        "closeRequests",
        closeRequests.pipe(Stream.map(() => AiChatMessage.RequestedClose())),
      ),
  ],
  view: (h, model) => {
    const status = AsyncResult.isSuccess(h.queries.status)
      ? h.queries.status.value
      : undefined
    const conversation = AsyncResult.isSuccess(h.queries.conversation)
      ? h.queries.conversation.value
      : { messageCount: 0, items: [] }
    const attachments = AsyncResult.isSuccess(h.queries.attachments)
      ? h.queries.attachments.value
      : []
    const sending = h.isRunning(SendAiChatMessage)
    // Sending to an inactive chat starts a new one
    const inactive = status?.inactive === true && !sending
    const draftEmpty = model.draft.trim() === ""
    const stop = sending && draftEmpty

    return h.div
      .onMount(
        ReturnFocus({ open: model.open, returnFocus: model.returnFocus }),
      )
      .children(
        h.div
          .class("fixed floating-r floating-b z-50 flex items-center gap-2")
          .children(
            // The running timers sit to the left of the chat button
            TimerList(h, { key: "timers" }),
            h.button
              .attr("type", "button")
              .attr("data-chat-button", "")
              .attr("aria-label", "Open AI Chat")
              .attr("aria-keyshortcuts", toggleKeyShortcuts)
              .attr("title", `AI Sous-chef (${toggleShortcut})`)
              .class(
                "flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg motion-safe:active:scale-95 transition-transform cursor-pointer",
              )
              .on("click", AiChatMessage.ClickedOpen())
              .children(Icon(h, MessageSquare, { class: "h-6 w-6" })),
          ),
        // Desktop: a panel in the bottom-right corner, beside the page. Phones:
        // a sheet over the screen, behind which the page doesn't scroll
        h.div.class(!model.open && "hidden").children(
          model.open &&
            h.div
              .class(
                "fixed inset-0 z-50 bg-black/50 touch-none chat-panel:hidden",
              )
              .onMount(LockPageScroll())
              .on("click", AiChatMessage.ClickedOverlay()),
          Panel(h, model, {
            items: conversation.items,
            messageCount: conversation.messageCount,
            attachments,
            sending,
            inactive,
            lastActive: status?.lastActive,
            draftEmpty,
            stop,
          }),
        ),
      )
  },
})

export const AiChat = AiChatNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      AiChatStatus.layer,
      AiChatConversation.layer,
      AiChatAttachments.layer,
      AttachAiChatFiles.layer,
      RemoveAiChatAttachment.layer,
      SendAiChatMessage.layer,
      ClearAiChat.layer,
      ResumeAiChat.layer,
      OpenAiChatLink.layer,
      PushChatEntry.layer,
      LeaveChatEntry.layer,
    ),
  ),
)

// -----------------------------------------------------------------------------
// The panel
// -----------------------------------------------------------------------------

type H = Html.H<AiChatMessage>

interface PanelState {
  readonly items: ReadonlyArray<ChatItem>
  readonly messageCount: number
  readonly attachments: ReadonlyArray<{
    readonly name: string
    readonly previewUrl: string | undefined
  }>
  readonly sending: boolean
  readonly inactive: boolean
  readonly lastActive: number | undefined
  readonly draftEmpty: boolean
  readonly stop: boolean
}

// While the keyboard is up on a phone, `FollowVisualViewport` marks the
// panel `data-obstructed`, `data-short` when there's no room for the header,
// and `data-cramped` when there's room for the message field alone, so the
// panel covers exactly the visible part of the page.
const Panel = (h: H, model: AiChatModel, state: PanelState) =>
  h.div
    .attr("role", "region")
    .attr("aria-label", "AI Sous-chef")
    .onMount(FollowVisualViewport({ open: model.open }))
    .class(
      "group/chat flex flex-col fixed z-50 bg-background shadow-2xl inset-x-0 overscroll-none",
      "top-[calc(env(safe-area-inset-top)+0.5rem)] bottom-0 rounded-t-2xl",
      // paint the sheet below the visible area too, so the page doesn't
      // show between it and the keyboard's accessory bar
      "data-[obstructed]:top-(--chat-top) data-[obstructed]:bottom-auto data-[obstructed]:h-(--chat-height) data-[obstructed]:rounded-none data-[obstructed]:pt-[env(safe-area-inset-top)] data-[obstructed]:after:absolute data-[obstructed]:after:inset-x-0 data-[obstructed]:after:top-full data-[obstructed]:after:h-screen data-[obstructed]:after:bg-background data-[obstructed]:after:pointer-events-none chat-panel:after:hidden",
      "chat-panel:inset-auto chat-panel:right-4 chat-panel:floating-b chat-panel:rounded-2xl chat-panel:pt-0",
      model.maximized
        ? "chat-panel:top-4 chat-panel:h-auto chat-panel:w-[min(64rem,calc(100vw-2rem))]"
        : "chat-panel:top-auto chat-panel:w-[26rem] chat-panel:h-128 chat-panel:max-h-[calc(100dvh-7.5rem)]",
    )
    .children(
      Header(h, model),
      h.div
        .attr("role", "log")
        .attr("aria-label", "Messages")
        .class(
          "flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 bg-card group-data-[cramped]/chat:hidden",
        )
        .onMount(
          StickToBottom({
            open: model.open,
            messageCount: state.messageCount,
          }),
        )
        .children(
          state.items.length === 0
            ? EmptyChat(h)
            : MessagesList(h, model, state),
        ),
      PromptInput(h, model, state),
    )

const Header = (h: H, model: AiChatModel) =>
  h.div
    .class(
      "flex items-center justify-between border-b border-border pl-4 pr-2 py-2 touch-none",
      // too short for the header and the message field: keep the field,
      // the header returns with the keyboard down
      "group-data-[short]/chat:hidden chat-panel:flex!",
    )
    .children(
      h.div
        .class("flex items-center gap-2")
        .children(
          Icon(h, MessageSquare, { class: "h-5 w-5 text-primary" }),
          h.h2.class("text-lg font-semibold").children("AI Sous-chef"),
        ),
      h.div.class("flex items-center").children(
        h.button
          .attr("type", "button")
          .attr(
            "aria-label",
            model.maximized ? "Restore chat size" : "Maximize chat",
          )
          .attr("title", model.maximized ? "Restore size" : "Maximize")
          .class(
            buttonClass(
              { variant: "ghost", size: "icon" },
              "rounded-full hidden chat-panel:inline-flex",
            ),
          )
          .on(
            "click",
            model.maximized
              ? AiChatMessage.ClickedRestoreSize()
              : AiChatMessage.ClickedMaximize(),
          )
          .children(Icon(h, model.maximized ? Minimize2 : Maximize2)),
        h.button
          .attr("type", "button")
          .attr("aria-label", "Minimize chat")
          .attr("aria-keyshortcuts", toggleKeyShortcuts)
          .attr("title", `Minimize (${toggleShortcut})`)
          .class(
            buttonClass({ variant: "ghost", size: "icon" }, "rounded-full"),
          )
          .on("click", AiChatMessage.ClickedMinimize())
          .children(Icon(h, Minus)),
      ),
    )

const EmptyChat = (h: H) =>
  h.div
    .class(
      "flex flex-col gap-2 text-center h-full items-center justify-center text-muted-foreground mb-0 py-4",
    )
    .children(
      Icon(h, MessageSquare, { class: "h-12 w-12 mx-auto mb-2 opacity-50" }),
      h.p("Ask me anything about recipes or meal planning!"),
      h.div.class("flex flex-wrap justify-center mt-2 gap-2").children(
        tips.map((tip) =>
          h.button
            .key(tip.title)
            .attr("type", "button")
            .class(
              buttonClass({ variant: "outline", size: "sm" }, "rounded-full"),
            )
            .on("click", AiChatMessage.ClickedTip({ prompt: tip.prompt }))
            .children(tip.title),
        ),
      ),
    )

const MessagesList = (h: H, model: AiChatModel, state: PanelState) => {
  const { items } = state
  // Only tool calls made for the latest message can still be waiting on
  // results; a run from an earlier message that was stopped stays stopped
  const lastUserIndex = items.findLastIndex(
    (item) => item._tag === "Text" && item.role === "user",
  )
  const lastToolsIndex = items.findLastIndex((item) => item._tag === "Tools")
  const activeToolsIndex = lastToolsIndex > lastUserIndex ? lastToolsIndex : -1
  const onLink = (href: string) => AiChatMessage.ClickedLink({ href })
  return h.div.class("py-4").children(
    h.div
      .class(
        "space-y-3 motion-safe:transition-opacity motion-safe:duration-700",
        state.inactive && "opacity-40",
      )
      .children(
        items.map((item, i) =>
          item._tag === "Tools"
            ? h.div.key(String(i)).children(
                ToolActivityList(h, {
                  calls: item.calls,
                  active: state.sending && i === activeToolsIndex,
                  expanded: model.expandedToolCalls,
                  onToggle: (id) => AiChatMessage.ToggledToolCall({ id }),
                  onOpenLink: onLink,
                }),
              )
            : h.div
                .key(String(i))
                .class(
                  "flex",
                  item.role === "user" ? "justify-end" : "justify-start",
                )
                .children(
                  h.div
                    .attr("role", "article")
                    .class(
                      // 60ch of text plus the px-4 padding, but never wider
                      // than 90% of the panel on narrow screens
                      "max-w-[min(90%,calc(60ch+2rem))] rounded-2xl px-4 py-2 leading-tight overflow-auto break-words",
                      item.role === "user"
                        ? // links take the text's color, or they'd vanish
                          // into the bubble
                          "bg-primary text-primary-foreground [&_a]:text-primary-foreground"
                        : "bg-muted dark:bg-border text-foreground",
                    )
                    .children(
                      item.texts.map((text, idx) =>
                        ChatMarkdown(h, text, onLink).key(String(idx)),
                      ),
                    ),
                ),
        ),
      ),
    state.inactive && ResumeBar(h, state.lastActive),
  )
}

// A chat left alone for a while is set aside: the next message starts a new
// chat unless this brings the old one back.
const ResumeBar = (h: H, lastActive: number | undefined) =>
  h.div
    .class(
      "sticky bottom-0 -mx-4 mt-3 flex flex-col items-center gap-2 bg-linear-to-t from-card from-60% to-transparent px-4 pt-6 pb-1",
    )
    .children(
      lastActive !== undefined &&
        h.p
          .class("text-xs text-muted-foreground")
          .children(`Last used ${timeAgo(lastActive)}`),
      h.button
        .attr("type", "button")
        .class(
          buttonClass(
            { variant: "outline", size: "sm" },
            "rounded-full bg-card",
          ),
        )
        .on("click", AiChatMessage.ClickedResume())
        .children(Icon(h, RotateCcw), "Resume chat"),
    )

const PromptInput = (h: H, model: AiChatModel, state: PanelState) => {
  const submit = h.button
    .attr("aria-label", state.stop ? "Stop the reply" : "Send message")
    .disabled(!state.sending && state.draftEmpty)
    .class(
      buttonClass(
        { size: "icon" },
        "h-10 w-10 rounded-full bg-primary hover:bg-orange-700 group-data-[cramped]/chat:hidden",
      ),
    )
  return h.form
    .class(
      "border-t border-border p-2 pl-1 z-10 nav-pb chat-panel:pb-2! group-data-[obstructed]/chat:pb-2!",
      "group-data-[cramped]/chat:flex-1 group-data-[cramped]/chat:min-h-0 group-data-[cramped]/chat:p-0! group-data-[cramped]/chat:border-0",
    )
    .on("submit", AiChatMessage.SubmittedMessage())
    .children(
      h.div.class("flex gap-2 pl-15 group-data-[cramped]/chat:hidden").children(
        state.attachments.map(({ name, previewUrl }) =>
          h.div
            .key(name)
            .class("relative")
            .children(
              previewUrl !== undefined
                ? h.img
                    .attr("src", previewUrl)
                    .attr("alt", name)
                    .class(
                      "size-16 rounded-md object-cover border border-border mb-2",
                    )
                : h.div
                    .class(
                      "flex items-center gap-1.5 rounded-md border border-border bg-muted px-2 py-1.5 mb-2 max-w-32 overflow-hidden",
                    )
                    .children(
                      Icon(h, FileText, {
                        class: "size-4 shrink-0 text-muted-foreground",
                      }),
                      h.span
                        .class("text-xs truncate min-w-0")
                        .attr("title", name)
                        .children(name),
                    ),
              h.button
                .attr("type", "button")
                .attr("aria-label", `Remove ${name}`)
                .class(
                  buttonClass(
                    { variant: "outline", size: "icon" },
                    "absolute -top-2 -right-2 size-6 rounded-full",
                  ),
                )
                .on("click", AiChatMessage.ClickedRemoveAttachment({ name }))
                .children(Icon(h, X, { class: "size-4" })),
            ),
        ),
      ),
      h.div
        .class(
          "flex gap-2 items-center",
          "group-data-[cramped]/chat:h-full group-data-[cramped]/chat:items-stretch group-data-[cramped]/chat:gap-0",
        )
        .children(
          h.div.class("flex group-data-[cramped]/chat:hidden").children(
            h.button
              .attr("type", "button")
              .attr("aria-label", "Clear chat")
              .attr("title", "Clear chat")
              .class(buttonClass({ variant: "ghost", size: "icon" }, "size-8"))
              .on("click", AiChatMessage.ClickedClear())
              .children(Icon(h, Eraser)),
            h.button
              .attr("type", "button")
              .attr("aria-label", "Attach files")
              .attr("title", "Attach files")
              .class(
                buttonClass(
                  { variant: "ghost", size: "icon" },
                  "size-8 -mx-1.5",
                ),
              )
              .on("click", AiChatMessage.ClickedAttach())
              .children(Icon(h, Paperclip)),
            h.input
              .ref(ChatFileInput)
              .attr("type", "file")
              .attr("accept", accept)
              .attr("multiple", "")
              .attr("tabindex", "-1")
              .attr("aria-hidden", "true")
              .class("hidden")
              .value("")
              .on("change", ({ files }) => AiChatMessage.ChoseFiles({ files })),
          ),
          h.textarea
            .ref(ChatInput)
            .value(model.draft)
            .attr(
              "placeholder",
              state.inactive ? "Start a new chat..." : "Type your message...",
            )
            .class(
              "flex-1 rounded-lg border-2 border-border bg-card px-3 py-2 text-base focus:border-primary focus:outline-none field-sizing-content resize-none",
              // keep 16px text so iOS doesn't zoom, and scroll extra lines
              // inside the field
              "group-data-[cramped]/chat:h-full group-data-[cramped]/chat:min-h-0 group-data-[cramped]/chat:py-0 group-data-[cramped]/chat:border-0 group-data-[cramped]/chat:rounded-none group-data-[cramped]/chat:leading-tight group-data-[cramped]/chat:[field-sizing:fixed]",
            )
            .on("input", ({ value }) => AiChatMessage.UpdatedDraft({ value }))
            .on(
              "keydown",
              ({ key, shift, composing }) =>
                key === "Enter" && !shift && !composing
                  ? AiChatMessage.PressedEnter()
                  : undefined,
              { preventDefault: true },
            )
            .onMount(
              AttachPastedImages({
                names: state.attachments.map(({ name }) => name),
              }).pipe(
                Mount.map((files) => AiChatMessage.PastedImages({ files })),
              ),
            ),
          h.button
            .attr("type", "button")
            .attr("aria-label", "Hide keyboard")
            .class(
              "hidden group-data-[cramped]/chat:flex h-full shrink-0 items-center gap-1 px-5 text-xs leading-none font-medium text-primary",
            )
            .on("click", AiChatMessage.ClickedHideKeyboard())
            .children(
              Icon(h, ChevronDown, { class: "size-4" }),
              "Hide keyboard",
            ),
          // One submit button, as in the reference: while a reply comes in
          // and nothing is typed, pressing it stops the reply instead
          state.stop
            ? submit
                .attr("type", "submit")
                .on("click", AiChatMessage.ClickedStop(), {
                  preventDefault: true,
                })
                .children(
                  Icon(h, Square, { class: "animate-pulse text-white" }),
                )
            : submit.attr("type", "submit").children(
                Icon(h, Send, {
                  class: state.sending
                    ? "text-white animate-pulse"
                    : "text-white",
                }),
              ),
        ),
    )
}

// "3 hours ago", rounded to the nearest whole unit
const timeAgo = (at: number): string => {
  const seconds = Math.round((Date.now() - at) / 1000)
  const units: ReadonlyArray<readonly [Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 365 * 24 * 60 * 60],
    ["month", 30 * 24 * 60 * 60],
    ["day", 24 * 60 * 60],
    ["hour", 60 * 60],
    ["minute", 60],
  ]
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) {
      return relativeTime.format(-Math.round(seconds / size), unit)
    }
  }
  return relativeTime.format(-seconds, "second")
}
const relativeTime = new Intl.RelativeTimeFormat("en", { numeric: "always" })

// -----------------------------------------------------------------------------
// Mounts
// -----------------------------------------------------------------------------

/**
 * Puts focus back where it was before the chat opened when it's minimized,
 * or on the chat button when there was nowhere or it has gone.
 */
const ReturnFocus = Mount.make(
  "ReturnFocus",
  { args: { open: Schema.Boolean, returnFocus: Schema.Boolean } },
  (node: HTMLElement, _args, changes) =>
    Effect.gen(function* () {
      // Where the focus came from as it moved into the chat
      let before: HTMLElement | null = null
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const onFocusIn = (event: FocusEvent) => {
            const from = event.relatedTarget
            if (
              event.target instanceof Node &&
              node.contains(event.target) &&
              !(from instanceof Node && node.contains(from))
            ) {
              before = from instanceof HTMLElement ? from : null
            }
          }
          document.addEventListener("focusin", onFocusIn)
          return onFocusIn
        }),
        (onFocusIn) =>
          Effect.sync(() => document.removeEventListener("focusin", onFocusIn)),
      )
      let wasOpen = false
      yield* Stream.runForEach(changes, ({ open, returnFocus }) =>
        Effect.sync(() => {
          const closed = wasOpen && !open
          wasOpen = open
          if (!closed || !returnFocus) return
          const active = document.activeElement
          if (
            active !== null &&
            active !== document.body &&
            !node.contains(active)
          ) {
            return
          }
          const target: HTMLElement | null = before?.isConnected
            ? before
            : node.querySelector<HTMLElement>("[data-chat-button]")
          before = null
          target?.focus({ preventScroll: true })
        }),
      )
      return yield* Effect.never
    }),
)

/**
 * Stops the page scrolling behind the sheet on phones. The desktop panel
 * leaves the page scrollable, so it keeps the initial `visible`: any other
 * overflow on <html> turns the full-height <body> into its own scroller, and
 * the page jumps to the top.
 */
const LockPageScroll = Mount.make("LockPageScroll", {}, () =>
  Effect.acquireRelease(
    Effect.sync(() => {
      for (const element of [document.documentElement, document.body]) {
        element.classList.add("overflow-hidden", "chat-panel:overflow-visible")
      }
    }),
    () =>
      Effect.sync(() => {
        for (const element of [document.documentElement, document.body]) {
          element.classList.remove(
            "overflow-hidden",
            "chat-panel:overflow-visible",
          )
        }
      }),
  ).pipe(Effect.andThen(Effect.never)),
)

/**
 * Keeps the messages scrolled to the bottom while they grow, unless the
 * reader has scrolled up, and jumps to the bottom when the chat opens or a
 * message is added.
 */
const StickToBottom = Mount.make(
  "StickToBottom",
  { args: { open: Schema.Boolean, messageCount: Schema.Finite } },
  (node: HTMLElement, _args, changes) =>
    Effect.gen(function* () {
      let stuck = true
      const toBottom = () => {
        node.scrollTop = node.scrollHeight
        stuck = true
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const onScroll = () => {
            stuck = node.scrollHeight - node.scrollTop - node.clientHeight < 70
          }
          const follow = () => {
            if (stuck) node.scrollTop = node.scrollHeight
          }
          const mutations = new MutationObserver(follow)
          mutations.observe(node, {
            childList: true,
            subtree: true,
            characterData: true,
          })
          const resizes = new ResizeObserver(follow)
          resizes.observe(node)
          node.addEventListener("scroll", onScroll, { passive: true })
          return () => {
            mutations.disconnect()
            resizes.disconnect()
            node.removeEventListener("scroll", onScroll)
          }
        }),
        (stop) => Effect.sync(stop),
      )
      let last: { open: boolean; messageCount: number } | undefined
      yield* Stream.runForEach(changes, (args) =>
        Effect.sync(() => {
          if (
            last === undefined ||
            (args.open && !last.open) ||
            args.messageCount > last.messageCount
          ) {
            requestAnimationFrame(toBottom)
          }
          last = args
        }),
      )
      return yield* Effect.never
    }),
)

/**
 * Reports images pasted into the message field, so they're attached. Text
 * pastes as usual: Word, Excel and the like copy a picture of the text along
 * with it.
 */
const AttachPastedImages = Mount.makeStream(
  "AttachPastedImages",
  { args: { names: Schema.Array(Schema.String) } },
  (node: HTMLTextAreaElement, args, changes) =>
    Stream.callback<ReadonlyArray<File>>((queue) =>
      Effect.gen(function* () {
        let names = args.names
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            names = next.names
          }),
        ).pipe(Effect.forkScoped)
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            const onPaste = (event: ClipboardEvent) => {
              if (event.clipboardData === null) return
              const images = pastedImages(event.clipboardData, names)
              if (images.length === 0) return
              event.preventDefault()
              Queue.offerUnsafe(queue, images)
            }
            node.addEventListener("paste", onPaste)
            return onPaste
          }),
          (onPaste) =>
            Effect.sync(() => node.removeEventListener("paste", onPaste)),
        )
      }),
    ),
)

// -----------------------------------------------------------------------------
// The visible part of the page
// -----------------------------------------------------------------------------

interface VirtualKeyboard extends EventTarget {
  overlaysContent: boolean
  readonly boundingRect: DOMRect
}

/**
 * Chromium's VirtualKeyboard API. With `overlaysContent` set, the keyboard
 * covers the page without resizing it and reports where it is. On an Android
 * phone, Chrome drawing under the gesture bar reported a visual viewport that
 * ran 24px behind the keyboard, while this reported the keyboard's real top.
 */
const virtualKeyboard =
  typeof navigator === "undefined"
    ? undefined
    : (navigator as Navigator & { readonly virtualKeyboard?: VirtualKeyboard })
        .virtualKeyboard

interface ViewportReading {
  /** Distance from the top of the layout viewport to the visible area */
  readonly top: number
  /** Height of the visible area */
  readonly height: number
  /** Whether something, like the on-screen keyboard, covers the page */
  readonly obstructed: boolean
}

// On an Android phone, Chrome 155 draws the page under the gesture bar. The
// first keyboard moved the page above the bar, shrinking it by the bar's
// height, but a keyboard raised again left the page under the bar while still
// measuring itself without it, so the keyboard reached that much higher than
// its rect said. Remember the page's height with the keyboard down, and how
// far a keyboard shrank it, for each page width.
let keyboardDown = { width: 0, height: 0 }
let keyboardShrink = { width: 0, height: 0 }

const keyboardBottom = (): number => {
  const { innerWidth: width, innerHeight: height } = window
  const shrink = keyboardDown.width === width ? keyboardDown.height - height : 0
  if (shrink > 0) {
    keyboardShrink = { width, height: shrink }
    return height
  }
  return keyboardShrink.width === width
    ? height - keyboardShrink.height
    : height
}

/**
 * The part of the page that is visible. iOS doesn't resize the page for the
 * keyboard: it shrinks the visual viewport and pans it down the page, so
 * fixed elements have to follow both its size and its offset.
 */
const readViewport = (): ViewportReading => {
  const viewport = window.visualViewport
  if (!viewport) {
    return { top: 0, height: window.innerHeight, obstructed: false }
  }
  const top = Math.max(0, Math.round(viewport.offsetTop))
  // Chrome 124 reported the right height with a wrong top, so measure from
  // the bottom of the page
  const keyboard = virtualKeyboard?.overlaysContent
    ? virtualKeyboard.boundingRect.height
    : 0
  if (keyboard > 0) {
    return {
      top,
      height: Math.round(keyboardBottom() - keyboard) - top,
      obstructed: true,
    }
  }
  keyboardDown = { width: window.innerWidth, height: window.innerHeight }
  return {
    top,
    height: Math.round(viewport.height),
    // iOS 26 can shrink innerHeight to match while the keyboard is up, but
    // then it has panned the visual viewport down the page
    obstructed:
      window.innerHeight - viewport.height >= 1 || viewport.offsetTop >= 1,
  }
}

const setFlag = (node: HTMLElement, name: string, on: boolean) => {
  if (on) node.setAttribute(name, "")
  else node.removeAttribute(name)
}

/**
 * Has the chat cover exactly the visible part of the page while the keyboard
 * is up on a phone: writes `--chat-top` and `--chat-height` on the panel and
 * marks it `data-obstructed`, `data-short` and `data-cramped`. While the chat
 * is open, a Chromium keyboard overlays the page so it can say where it is.
 * With nothing of the page visible the chat can't be seen, so the keyboard
 * is lowered to get the screen back.
 */
const FollowVisualViewport = Mount.make(
  "FollowVisualViewport",
  { args: { open: Schema.Boolean } },
  (node: HTMLElement, args, changes) =>
    Effect.gen(function* () {
      let open = args.open
      let last: (ViewportReading & { collapsed: boolean }) | undefined
      const scrollLogToBottom = () =>
        setTimeout(() => {
          const log = node.querySelector<HTMLElement>("[role=log]")
          if (log) log.scrollTop = log.scrollHeight
        }, 10)
      const update = () => {
        const reading = readViewport()
        // Safari in landscape has reported a negative height when its
        // toolbars and the keyboard cover the screen; keep the last visible
        // values then
        const collapsed = !(reading.height > 0)
        const next = collapsed
          ? {
              ...(last ?? {
                top: 0,
                height: window.innerHeight,
                obstructed: false,
              }),
              collapsed: true,
            }
          : { ...reading, collapsed: false }
        const obstructedChanged = last?.obstructed !== next.obstructed
        last = next
        node.style.setProperty("--chat-top", `${next.top}px`)
        node.style.setProperty("--chat-height", `${next.height}px`)
        setFlag(node, "data-obstructed", next.obstructed)
        setFlag(node, "data-short", next.obstructed && next.height < 160)
        setFlag(node, "data-cramped", next.obstructed && next.height < 64)
        if (open && next.collapsed) {
          const input = node.querySelector("textarea")
          if (input !== null && document.activeElement === input) input.blur()
        }
        if (obstructedChanged) scrollLogToBottom()
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const viewport = window.visualViewport
          viewport?.addEventListener("resize", update)
          viewport?.addEventListener("scroll", update)
          virtualKeyboard?.addEventListener("geometrychange", update)
          update()
          return () => {
            viewport?.removeEventListener("resize", update)
            viewport?.removeEventListener("scroll", update)
            virtualKeyboard?.removeEventListener("geometrychange", update)
            if (virtualKeyboard) virtualKeyboard.overlaysContent = false
          }
        }),
        (stop) => Effect.sync(stop),
      )
      yield* Stream.runForEach(changes, (next) =>
        Effect.sync(() => {
          const opened = next.open && !open
          open = next.open
          if (virtualKeyboard) virtualKeyboard.overlaysContent = open
          update()
          if (opened) scrollLogToBottom()
        }),
      )
      return yield* Effect.never
    }),
)
