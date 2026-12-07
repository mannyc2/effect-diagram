/**
 * A drawing with its caption. `plate` sets it large on a raised plate, the caption in a bar along its foot, as the
 * homepage shows its drawings; `plain` sets it in running text, the caption under it. The caption says what the
 * drawing shows, in a sentence; what is drawn says the rest.
 */
import type { Html } from "effect/ui/html"
import { Button } from "./Button.ts"
import { define, type Slot } from "./Design.ts"
import { formsDrawing, samples } from "./samples.ts"

export const frames = ["plate", "plain"] as const

export interface FigureProps<M> {
  /** What the drawing shows, in a sentence. */
  readonly caption: string
  readonly frame?: (typeof frames)[number]
  /** What sits at the caption's end on a plate: a link on to the drawing's example. */
  readonly end?: Slot<M>
  /** The most of the drawing's height it shows, in px, before the rest scrolls inside it; all of it when left out. */
  readonly most?: number
  /** The drawing. */
  readonly children: Slot<M>
}

export const Figure = <M>(
  h: Html.H<M>,
  { caption, children, end, frame = "plate", most }: FigureProps<M>
) =>
  h.figure.attrs({ class: "figure", "data-frame": frame }).children(
    h.div.attrs({
      class: "figure-stage",
      ...(most === undefined ? {} : { tabindex: "0", style: `--figure-most:${most}px` })
    }).children(children),
    h.figcaption.attrs({ class: "figure-caption" }).children(
      h.span.attrs({ class: "figure-title" }).children(caption),
      end === undefined || frame === "plain" ? null : h.span.attrs({ class: "figure-end" }).children(end)
    )
  )

export const spec = define<FigureProps<never>>()({
  name: "Figure",
  group: "Components",
  summary: "A drawing with its caption: large on a plate, or plain in running text.",
  variants: { frame: frames },
  props: {
    caption: { type: "string", about: "What the drawing shows, in a sentence." },
    frame: { default: `"plate"`, about: "A raised plate with the caption in a bar, or plain in running text." },
    end: { type: "content", about: "On a plate, what sits at the caption's end: a link on to the example." },
    most: { type: "number", about: "How much of a tall drawing's height it shows before the rest scrolls inside it." },
    children: { type: "content", about: "The drawing: a `Responsive` view, so it re-forms with the figure." }
  },
  stage: "stretch",
  demo: (h, { frame }) =>
    Figure(h, {
      frame,
      caption: samples.timeline.title,
      end: Button(h, { label: "Open in the playground", href: "/play", size: "sm", variant: "ghost" }),
      children: formsDrawing(h, samples.timeline)
    }),
  examples: [
    {
      title: "Cut to a height",
      about: "A drawing taller than a screen shows that much of itself, and the rest scrolls inside the plate.",
      view: (h) =>
        Figure(h, { caption: samples.timeline.title, most: 160, children: formsDrawing(h, samples.timeline) })
    }
  ]
})
