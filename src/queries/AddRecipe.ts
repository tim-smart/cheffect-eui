import { Command, Query } from "@effect/ui"
import { Effect, Schema, Stream } from "effect"
import { createRecipeFromUrl, recipeFromImages } from "@/Recipes/actions"
import { isAiEnabled, isAiEnabledChanges } from "@/services/AiHelpers"

const withContext = <R>() => Effect.context<R>()

/** Whether an OpenAI key is set, so the AI imports can run */
export class IsAiEnabled extends Query.StreamService<IsAiEnabled>()(
  "recipes/IsAiEnabled",
  { success: Schema.Boolean },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<Stream.Services<typeof isAiEnabledChanges>>(),
      (context) => () =>
        isAiEnabledChanges.pipe(Stream.orDie, Stream.provideContext(context)),
    ),
  )
}

/** Queues a link for the extractor, which adds the recipe when it's read */
export class ImportRecipeFromUrl extends Command.Service<ImportRecipeFromUrl>()(
  "recipes/ImportRecipeFromUrl",
  { args: { url: Schema.String } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<Effect.Services<ReturnType<typeof createRecipeFromUrl>>>(),
      (context) =>
        ({ url }) =>
          createRecipeFromUrl(url).pipe(
            Effect.provideContext(context),
            Effect.ignore({ log: true }),
          ),
    ),
  )
}

const toFileList = (files: ReadonlyArray<File>): FileList => {
  const transfer = new DataTransfer()
  for (const file of files) transfer.items.add(file)
  return transfer.files
}

/** Reads recipes from photos with the AI; the toast reports how it went */
export class ImportRecipeFromImages extends Command.Service<ImportRecipeFromImages>()(
  "recipes/ImportRecipeFromImages",
  { args: { files: Schema.Array(Schema.instanceOf(File)) } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<Effect.Services<ReturnType<typeof recipeFromImages>>>(),
      (context) =>
        ({ files }) =>
          recipeFromImages(toFileList(files)).pipe(
            Effect.provideContext(context),
            Effect.ignore({ log: true }),
          ),
    ),
  )
}

/**
 * Queues a link shared to the app, when the AI is set up; without it the
 * share is dropped, as the reference does
 */
export class ImportSharedUrl extends Command.Service<ImportSharedUrl>()(
  "recipes/ImportSharedUrl",
  { args: { url: Schema.String } },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      withContext<
        | Effect.Services<typeof isAiEnabled>
        | Effect.Services<ReturnType<typeof createRecipeFromUrl>>
      >(),
      (context) =>
        ({ url }) =>
          isAiEnabled.pipe(
            Effect.flatMap((enabled) =>
              enabled ? createRecipeFromUrl(url) : Effect.void,
            ),
            Effect.provideContext(context),
            Effect.ignore({ log: true }),
          ),
    ),
  )
}
