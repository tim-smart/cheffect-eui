import { Effect } from "effect"
import { type writeGroceryItems } from "./runtime.ts"

/** What the grocery writes need, all in the app's services */
export type GroceryServices = Effect.Services<
  ReturnType<typeof writeGroceryItems>
>
/**
 * A Command body run with the app's services. A write that fails is logged,
 * as the reference app did, and the list shows what was written.
 */
export const groceryWriter = <Args>(
  body: (args: Args) => Effect.Effect<void, unknown, GroceryServices>,
) =>
  Effect.map(
    Effect.context<GroceryServices>(),
    (context) => (args: Args) =>
      body(args).pipe(
        Effect.catchCause(Effect.logWarning),
        Effect.provideContext(context),
      ),
  )
