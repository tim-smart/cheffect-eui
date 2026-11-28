import { Query } from "@effect/ui"
import { Schema, Stream } from "effect"
import { attachments } from "../../aiChat/services/Attachments.ts"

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
