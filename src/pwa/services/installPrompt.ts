import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { toast } from "../../toasts/services/toast.ts"

/** Offers to add Cheffect to the home screen when the browser allows it */
export const InstallPrompt = Layer.effectDiscard(
  Effect.acquireRelease(
    Effect.sync(() => {
      const onBeforeInstallPrompt = (e: any) => {
        e.preventDefault()
        toast("Add Cheffect to the home screen", {
          action: {
            label: "Install",
            onClick() {
              e.prompt()
            },
          },
        })
      }
      window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt, {
        once: true,
      })
      return onBeforeInstallPrompt
    }),
    (listener) =>
      Effect.sync(() =>
        window.removeEventListener("beforeinstallprompt", listener),
      ),
  ),
)
