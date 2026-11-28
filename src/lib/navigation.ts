/**
 * Navigation for modules outside the component tree, such as a toast's
 * "View" button or the AI assistant. `main.ts` connects it to the Router.
 */
import * as Atom from "effect/reactivity/Atom"
import { appRegistry } from "./registry"

export interface CurrentLocation {
  readonly pathname: string
  readonly search: string
  readonly href: string
}

const initialLocation = (): CurrentLocation =>
  typeof window === "undefined"
    ? { pathname: "/", search: "", href: "/" }
    : {
        pathname: window.location.pathname,
        search: window.location.search,
        href: window.location.pathname + window.location.search,
      }

/** The location the Router last settled on */
export const locationAtom = Atom.make<CurrentLocation>(initialLocation()).pipe(
  Atom.keepAlive,
)

export const currentLocation = (): CurrentLocation =>
  appRegistry.get(locationAtom)

type Navigator = (
  href: string,
  options?: { readonly replace?: boolean | undefined },
) => void

let navigator: Navigator = (href, options) => {
  if (options?.replace) window.location.replace(href)
  else window.location.assign(href)
}

export const setNavigator = (next: Navigator) => {
  navigator = next
}

export const navigate = (
  href: string,
  options?: { readonly replace?: boolean | undefined },
) => navigator(href, options)
