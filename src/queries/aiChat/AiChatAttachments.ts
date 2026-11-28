import { Query } from "@effect/ui"
import { Schema, Stream } from "effect"
import * as Cell from "../../lib/Cell.ts"

// -----------------------------------------------------------------------------
// Attachments
// -----------------------------------------------------------------------------

interface Attachment {
  readonly file: File
  /** An object URL to preview an image with */
  readonly previewUrl: string | undefined
}
// The files waiting to go with the next message. `File`s aren't plain data,
// so they wait here rather than in the chat's Model.
const attachments: Cell.Cell<ReadonlyArray<Attachment>> = Cell.of<
  ReadonlyArray<Attachment>
>([])
export const AttachmentEntry = Schema.Struct({
  name: Schema.String,
  previewUrl: Schema.UndefinedOr(Schema.String),
})
/** The files waiting to go with the next message */
export class AiChatAttachments extends Query.StreamService<AiChatAttachments>()(
  "aiChat/AiChatAttachments",
  { success: Schema.Array(AttachmentEntry) },
) {
  static readonly layer = this.toLayer(() =>
    attachments.changes.pipe(
      Stream.map((list) =>
        list.map(({ file, previewUrl }) => ({ name: file.name, previewUrl })),
      ),
    ),
  )
}
