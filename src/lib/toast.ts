/**
 * Toasts that any module can post, with sonner's call shape: `toast(title)`,
 * `toast.success`, `toast.error`, `toast.loading` and `toast.dismiss`.
 * Passing an existing `id` replaces that toast, so a loading toast turns into
 * its result. The `Toaster` component renders `toastsAtom`.
 *
 * Callbacks stay in this module, keyed by toast id, so the list itself is
 * plain data a component can hold.
 */
import * as Atom from "effect/reactivity/Atom"
import { appRegistry } from "./registry"

export type ToastKind = "default" | "success" | "error" | "loading"

export interface ToastEntry {
  readonly id: string
  readonly kind: ToastKind
  readonly title: string
  readonly description: string | undefined
  readonly actionLabel: string | undefined
  readonly cancelLabel: string | undefined
}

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

export const toastsAtom = Atom.make<ReadonlyArray<ToastEntry>>([]).pipe(
  Atom.keepAlive,
)

interface Handlers {
  readonly action: ToastButton | undefined
  readonly cancel: ToastButton | undefined
  readonly onDismiss: (() => void) | undefined
  readonly timer: ReturnType<typeof setTimeout> | undefined
}

const handlers = new Map<string, Handlers>()
let nextId = 0

const show = (
  kind: ToastKind,
  title: string,
  options: ToastOptions = {},
): string => {
  const id = options.id === undefined ? `toast-${++nextId}` : String(options.id)
  const previous = handlers.get(id)
  if (previous?.timer !== undefined) clearTimeout(previous.timer)
  const duration =
    options.duration ?? (kind === "loading" ? Infinity : kind === "error" ? 6000 : 4000)
  handlers.set(id, {
    action: options.action,
    cancel: options.cancel,
    onDismiss: options.onDismiss,
    timer: Number.isFinite(duration)
      ? setTimeout(() => dismiss(id), duration)
      : undefined,
  })
  const entry: ToastEntry = {
    id,
    kind,
    title,
    description: options.description,
    actionLabel: options.action?.label,
    cancelLabel: options.cancel?.label,
  }
  appRegistry.update(toastsAtom, (toasts) =>
    toasts.some((toast) => toast.id === id)
      ? toasts.map((toast) => (toast.id === id ? entry : toast))
      : [...toasts, entry].slice(-4),
  )
  return id
}

const dismiss = (id?: string | number): void => {
  const ids =
    id === undefined
      ? appRegistry.get(toastsAtom).map((toast) => toast.id)
      : [String(id)]
  for (const key of ids) {
    const entry = handlers.get(key)
    if (entry?.timer !== undefined) clearTimeout(entry.timer)
    handlers.delete(key)
    entry?.onDismiss?.()
  }
  appRegistry.update(toastsAtom, (toasts) =>
    toasts.filter((toast) => !ids.includes(toast.id)),
  )
}

/** Runs a toast's action or cancel button, then closes the toast */
export const pressToastButton = (id: string, button: "action" | "cancel") => {
  const entry = handlers.get(id)
  entry?.[button]?.onClick()
  dismiss(id)
}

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
