/**
 * Navigation for modules outside the component tree, such as a toast's
 * "View" button or the AI assistant. `AppLifetime` connects it to the Router.
 */
import * as Cell from "./Cell.ts"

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
export const location: Cell.Cell<CurrentLocation> = Cell.of(initialLocation())

export const currentLocation = (): CurrentLocation => location.get()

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
