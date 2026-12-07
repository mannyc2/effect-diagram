/**
 * Code as it is written: a text, a command, a file. The head names it (a file's name, or the language) when the
 * reader needs to know which; without a head it is a plain block. Long lines scroll inside the block, never the page.
 */
import type { Html } from "effect/ui/html"
import { define } from "./Design.ts"

export interface CodeBlockProps {
  readonly code: string
  /** The file it is, or what it is written in. */
  readonly title?: string
  /** Lines it shows before it scrolls; all of them when left out. */
  readonly lines?: number
}

export const CodeBlock = <M>(h: Html.H<M>, { code, lines, title }: CodeBlockProps) =>
  h.figure.attrs({ class: "code-block" }).children(
    title === undefined ? null : h.figcaption.attrs({ class: "code-block-title" }).children(title),
    h.pre.attrs({
      class: "code-block-body",
      tabindex: "0",
      ...(lines === undefined ? {} : { style: `--code-block-lines:${lines}` })
    }).children(h.code(code))
  )

const flow = `flowchart LR
  text[A diagram's text] --> read[Read]
  read --> check{Check}
  check -->|no problems| draw[Draw to SVG]
  check -->|problems| fix[Fix the text]`

export const spec = define<CodeBlockProps>()({
  name: "CodeBlock",
  group: "Primitives",
  summary: "Code as it is written, with the file or language it is when that matters.",
  variants: {},
  props: {
    code: { type: "string", about: "The code, exactly." },
    title: { type: "string", about: "The file it is, or the language: shown in a head above it." },
    lines: { type: "number", about: "How many lines it shows before it scrolls." }
  },
  stage: "stretch",
  demo: (h) => CodeBlock(h, { code: flow, title: "flow.mmd" }),
  examples: [
    { title: "Without a head", view: (h) => CodeBlock(h, { code: "bun add effect-diagram effect" }) },
    {
      title: "Cut to a few lines",
      about: "The rest scrolls inside the block.",
      view: (h) => CodeBlock(h, { code: flow, title: "flow.mmd", lines: 3 })
    }
  ]
})
