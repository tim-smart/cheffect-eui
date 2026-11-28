import type { Html } from "@effect/ui/html"
import { Markdown, MarkdownParser } from "@effect/ui/html"
import type { View } from "@effect/ui"
import * as Option from "effect/Option"

// The assistant writes Markdown, and the chat shows it as it streams in. The
// parser takes a subset: raw HTML, task lists, footnotes and reference links
// fail it. A reply that fails is shown a paragraph at a time, each one that
// fails as plain text, so one stray tag doesn't flatten the whole reply.

type Parsed =
  | { readonly _tag: "Document"; readonly document: Markdown.Document }
  | { readonly _tag: "Text"; readonly text: string }

const parseChunk = (text: string): Parsed => {
  try {
    return { _tag: "Document", document: MarkdownParser.parseMarkdown(text) }
  } catch {
    return { _tag: "Text", text }
  }
}

const parse = (text: string): ReadonlyArray<Parsed> => {
  const whole = parseChunk(text)
  if (whole._tag === "Document") return [whole]
  return text
    .split(/\n{2,}/)
    .filter((chunk) => chunk.trim() !== "")
    .map(parseChunk)
}

// Replies are parsed again on every render, and a long chat has many, so the
// latest ones are kept. A streaming reply misses every time, which is fine.
const cache = new Map<string, ReadonlyArray<Parsed>>()
const cached = (text: string): ReadonlyArray<Parsed> => {
  const hit = cache.get(text)
  if (hit !== undefined) {
    cache.delete(text)
    cache.set(text, hit)
    return hit
  }
  const parsed = parse(text)
  cache.set(text, parsed)
  if (cache.size > 200) cache.delete(cache.keys().next().value!)
  return parsed
}

const isInApp = (url: string): boolean => {
  try {
    return new URL(url, window.location.href).origin === window.location.origin
  } catch {
    return false
  }
}

/**
 * Markdown as the chat shows it, styled as the reference's Streamdown did.
 * A link into the app goes through `onLink`, so the chat can close as it
 * opens; any other opens in a new tab.
 */
export const ChatMarkdown = <M>(
  h: Html.H<M>,
  text: string,
  onLink: (href: string) => M,
) => {
  const views: Partial<Markdown.Views<M>> = {
    Paragraph: (h, _paragraph, content) => h.p.children(content),
    Strong: (h, _strong, content) =>
      h.span.class("font-semibold").children(content),
    Link: (h, { url, title }, content) =>
      isInApp(url)
        ? h.a
            .attr("href", url)
            .attr("title", Option.getOrUndefined(title))
            .class("wrap-anywhere font-medium text-primary underline")
            .on("click", onLink(url), { preventDefault: true })
            .children(content)
        : h.a
            .attr("href", url)
            .attr("title", Option.getOrUndefined(title))
            .attr("target", "_blank")
            .attr("rel", "noopener noreferrer")
            .class("wrap-anywhere font-medium text-primary underline")
            .children(content),
    Heading: (h, { level }, content) => {
      const size =
        level === 1 ? "text-2xl" : level === 2 ? "text-xl" : "text-lg"
      return h.div
        .attr("role", "heading")
        .attr("aria-level", String(level))
        .class("mt-6 mb-2 font-semibold", size)
        .children(content)
    },
    List: (h, { isOrdered, startNumber }, items) =>
      isOrdered
        ? h.ol
            .attr(
              "start",
              Option.getOrUndefined(Option.map(startNumber, String)),
            )
            .class("list-inside list-decimal whitespace-normal [li_&]:pl-6")
            .children(items)
        : h.ul
            .class("list-inside list-disc whitespace-normal [li_&]:pl-6")
            .children(items),
    ListItem: (h, _item, blocks) =>
      h.li.class("py-1 [&>p]:inline").children(blocks),
    Blockquote: (h, _blockquote, blocks) =>
      h.blockquote
        .class(
          "my-4 border-muted-foreground/30 border-l-4 pl-4 text-muted-foreground italic",
        )
        .children(blocks),
    ThematicBreak: (h) => h.hr.class("my-6 border-border"),
    InlineCode: (h, { value }) =>
      h.code
        .class("rounded bg-muted px-1.5 py-0.5 font-mono text-sm")
        .children(value),
    CodeBlock: (h, { value }) =>
      h.pre
        .class(
          "my-4 overflow-x-auto rounded-lg border border-border bg-background/60 p-3 font-mono text-sm",
        )
        .children(h.code.children(value)),
    Table: (h, _table, headerRow, bodyRows) =>
      h.div
        .class("my-4 overflow-x-auto")
        .children(
          h.table
            .class("w-full border-collapse border border-border text-sm")
            .children(
              h.thead.class("bg-muted/80").children(headerRow),
              h.tbody.class("divide-y divide-border").children(bodyRows),
            ),
        ),
    TableRow: (h, _row, cells) =>
      h.tr.class("border-b border-border").children(cells),
    TableCell: (h, _cell, content, alignment, isHeader) =>
      (isHeader ? h.th : h.td)
        .class(
          "px-3 py-2",
          isHeader && "font-semibold whitespace-nowrap",
          alignment === "Center"
            ? "text-center"
            : alignment === "Right"
              ? "text-right"
              : "text-left",
        )
        .children(content),
    Image: (h, { url, alt }) =>
      h.img.attr("src", url).attr("alt", alt).class("max-w-full rounded-lg"),
  }
  return h.div
    .class(
      "space-y-4 whitespace-normal [&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
    )
    .children(
      cached(text).flatMap((parsed): ReadonlyArray<View.Content<M> | string> =>
        parsed._tag === "Document"
          ? Markdown.viewBlocks(h, parsed.document, { views })
          : [h.p.class("whitespace-pre-wrap").children(parsed.text)],
      ),
    )
}
