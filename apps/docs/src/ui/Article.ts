/**
 * A guide's running content, in order: its headings, its paragraphs, its code, its notes and its drawings. Each
 * block carries the id a link, the page's list of its sections and the character find it by. Words keep to a column
 * of running text's width; a drawing or a block of code may run to the article's edge. A block that holds a drawing
 * keeps close to the words or the code before it, which introduce it, and stands apart from what follows.
 */
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { CodeBlock } from "./CodeBlock.ts"
import { define } from "./Design.ts"
import { Figure } from "./Figure.ts"
import { Note } from "./Note.ts"
import { Prose } from "./Prose.ts"
import { formsDrawing, samples } from "./samples.ts"

export interface ArticleProps<M> {
  readonly children: View.Children<M, never>
}

export const Article = <M>(h: Html.H<M>, { children }: ArticleProps<M>) =>
  h.div.attrs({ class: "article" }).children(children)

export interface ArticleHeadingProps {
  /** The id a link to the section finds it by. */
  readonly id: string
  /** A section's heading (2), or a heading inside one (3). */
  readonly level: 2 | 3
  readonly text: string
}

/** A heading in an article: a section's (`level` 2), or one inside a section (3). */
export const ArticleHeading = <M>(h: Html.H<M>, { id, level, text }: ArticleHeadingProps) =>
  (level === 2 ? h.h2 : h.h3).attrs({ class: "article-heading", id, "data-level": `${level}` }).children(text)

export interface ArticleBlockProps<M> {
  /** The id a link, or the character, finds it by. */
  readonly id: string
  /** It holds a drawing (with its code or the drawings it adds): close to what comes before, apart from what follows. */
  readonly drawing?: boolean
  readonly children: View.Children<M, never>
}

/** A block of an article under its id: words, code, or a drawing with what goes with it, one under another. */
export const ArticleBlock = <M>(h: Html.H<M>, { children, drawing = false, id }: ArticleBlockProps<M>) =>
  h.div.attrs({ class: "article-block", id, ...(drawing ? { "data-drawing": "" } : {}) }).children(children)

export const spec = define<ArticleProps<never>>()({
  name: "Article",
  group: "Layout",
  summary: "A guide's running content: headings with ids, paragraphs, code, notes and drawings, in order.",
  variants: {},
  props: {
    children: {
      type: "content",
      about: "The guide's blocks in order: `ArticleHeading`s, and `ArticleBlock`s of `Prose`, a `CodeBlock`, a " +
        "`Note` or a `Figure` (`drawing`)."
    }
  },
  stage: "stretch",
  demo: (h) =>
    Article(h, {
      children: [
        ArticleHeading(h, { id: "article-demo-draw", level: 2, text: "Draw a diagram from its text" }),
        ArticleBlock(h, {
          id: "article-demo-how",
          children: [
            Prose(h, {
              markdown: "Read the text with the type's codec, then draw the model at the width it has. `Svg.write` " +
                "writes the SVG."
            })
          ]
        }),
        ArticleBlock(h, {
          id: "article-demo-code",
          children: [CodeBlock(h, { code: "const svg = Svg.write(drawn.scene)", title: "draw.ts" })]
        }),
        ArticleBlock(h, {
          id: "article-demo-drawn",
          drawing: true,
          children: [Figure(h, { caption: samples.timeline.title, children: formsDrawing(h, samples.timeline) })]
        }),
        ArticleHeading(h, { id: "article-demo-width", level: 3, text: "At a phone's width" }),
        ArticleBlock(h, {
          id: "article-demo-narrow",
          children: [Prose(h, { markdown: "The same model takes a narrower form instead of shrinking." })]
        }),
        ArticleBlock(h, {
          id: "article-demo-note",
          children: [Note(h, { children: ["A drawing's words stay the size the look sets."] })]
        })
      ]
    })
})
