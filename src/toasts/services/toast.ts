/**
 * Toasts that any module can post, with sonner's call shape: `toast(title)`,
 * `toast.success`, `toast.error`, `toast.loading` and `toast.dismiss`.
 * Passing an existing `id` replaces that toast, so a loading toast turns into
 * its result.
 *
 * The ui-kit `ToastProvider` owns the toasts on screen, their timers and
 * their stacking, and only takes requests from components below it. So this
 * module keeps the requests, and the `Toaster` relays them to the provider
 * through a Subscription. Buttons stay here, keyed by toast id, so what
 * reaches the provider is plain data.
 */
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import * as Cell from "../../lib/Cell.ts"

export type ToastKind = "default" | "success" | "error" | "loading"

export interface ToastButton {
  readonly label: string
  readonly onClick: () => void
}

export interface ToastOptions {
  readonly id?: string | number | undefined
  readonly description?: string | undefined
  readonly action?: ToastButton | undefined
  readonly cancel?: ToastButton | undefined
  /** Milliseconds before it closes, `Infinity` to stay. Default 4000 */
  readonly duration?: number | undefined
  readonly onDismiss?: (() => void) | undefined
}

/** A toast as the provider takes it, in `RequestedAdd` */
export interface ToastContent {
  readonly id: string
  readonly title: string
  readonly description?: string
  readonly type: ToastKind
  readonly timeout: number
  readonly priority: "low" | "high"
}

export type ToastRequest =
  | { readonly _tag: "Add"; readonly toast: ToastContent }
  | { readonly _tag: "Close"; readonly id: string }

/** The labels of each shown toast's buttons, by toast id */
export interface ToastLabels {
  readonly action: string | undefined
  readonly cancel: string | undefined
}

export const toastLabels: Cell.Cell<ReadonlyMap<string, ToastLabels>> = Cell.of<
  ReadonlyMap<string, ToastLabels>
>(new Map())

interface Shown {
  readonly content: ToastContent
  readonly action: ToastButton | undefined
  readonly cancel: ToastButton | undefined
  readonly onDismiss: (() => void) | undefined
}

const shown = new Map<string, Shown>()
const listeners = new Set<(request: ToastRequest) => void>()
let nextId = 0

const publish = (request: ToastRequest) => {
  for (const listener of listeners) listener(request)
}

const syncLabels = () =>
  toastLabels.set(
    new Map(
      Array.from(shown, ([id, entry]) => [
        id,
        { action: entry.action?.label, cancel: entry.cancel?.label },
      ]),
    ),
  )

const show = (
  kind: ToastKind,
  title: string,
  options: ToastOptions = {},
): string => {
  const id = options.id === undefined ? `toast-${++nextId}` : String(options.id)
  const duration =
    options.duration ??
    (kind === "loading" ? Infinity : kind === "error" ? 6000 : 4000)
  const content: ToastContent = {
    id,
    title,
    ...(options.description === undefined
      ? {}
      : { description: options.description }),
    type: kind,
    timeout: Number.isFinite(duration) ? duration : 0,
    priority: kind === "error" ? "high" : "low",
  }
  shown.set(id, {
    content,
    action: options.action,
    cancel: options.cancel,
    onDismiss: options.onDismiss,
  })
  syncLabels()
  publish({ _tag: "Add", toast: content })
  return id
}

const forget = (id: string) => {
  const entry = shown.get(id)
  if (entry === undefined) return
  shown.delete(id)
  syncLabels()
  entry.onDismiss?.()
}

const dismiss = (id?: string | number): void => {
  const ids = id === undefined ? Array.from(shown.keys()) : [String(id)]
  for (const key of ids) {
    forget(key)
    publish({ _tag: "Close", id: key })
  }
}

/** Every request, starting with the toasts already shown, for the `Toaster` */
export const toastRequests: Stream.Stream<ToastRequest> =
  Stream.callback<ToastRequest>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        for (const { content } of shown.values()) {
          Queue.offerUnsafe(queue, { _tag: "Add", toast: content })
        }
        const listener = (request: ToastRequest) =>
          Queue.offerUnsafe(queue, request)
        listeners.add(listener)
        return listener
      }),
      (listener) => Effect.sync(() => listeners.delete(listener)),
    ),
  )

/** Runs a toast's action or cancel button, then closes the toast */
export const pressToastButton = (id: string, button: "action" | "cancel") => {
  shown.get(id)?.[button]?.onClick()
  dismiss(id)
}

/** The provider closed a toast: its close button, Escape or its timeout */
export const toastDismissed = (id: string) => forget(id)

export const toast = Object.assign(
  (title: string, options?: ToastOptions) => show("default", title, options),
  {
    success: (title: string, options?: ToastOptions) =>
      show("success", title, options),
    error: (title: string, options?: ToastOptions) =>
      show("error", title, options),
    loading: (title: string, options?: ToastOptions) =>
      show("loading", title, options),
    dismiss,
  },
)
