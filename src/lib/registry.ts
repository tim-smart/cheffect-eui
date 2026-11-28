import * as AtomRegistry from "effect/reactivity/AtomRegistry"

/**
 * The one registry the app's atoms live in. Components read atoms through
 * queries built on it (see `lib/atomQuery.ts`), and modules outside the
 * component tree, such as toasts and navigation, write to it directly.
 */
export const appRegistry: AtomRegistry.AtomRegistry = AtomRegistry.make()
