/**
 * Running text written in Markdown: a guide's paragraphs, a type's notes. Effect UI's `Markdown.view` renders the
 * elements; Prose sets them in the type scale at a readable measure. Headings inside it are the page's own: a
 * guide's sections.
 */
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import { Markdown, MarkdownParser } from "effect/ui/html"
import { define } from "./Design.ts"

export interface ProseProps {
  readonly markdown: string
}

export const Prose = <M>(h: Html.H<M>, { markdown }: ProseProps) =>
  h.div.attrs({ class: "prose" }).children(Markdown.view(h, MarkdownParser.parseMarkdownLenient(markdown).document))

export const spec = define<ProseProps>()({
  name: "Prose",
  group: "Primitives",
  summary: "Running text written in Markdown, set at a readable measure.",
  variants: {},
  props: { markdown: { type: "string", about: "The text, in Markdown." } },
  stage: "stretch",
  demo: (h) =>
    Prose(h, {
      markdown: Array.join([
        "## Check before you draw",
        "",
        "`check` reads a text and lists its problems, each with the line it is on and, when there is one, the edit",
        "that fixes it. A text with an error is not drawn: [the playground](/play) shows why as you type.",
        "",
        "- An **error** stops the drawing.",
        "- A *warning* draws, and says what looks wrong.",
        "",
        "```",
        "effect-diagram check flow.mmd",
        "```",
        "",
        "> A note in a quote, when a guide quotes the spec it follows."
      ], "\n")
    })
})
