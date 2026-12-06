/**
 * /design's box for a drawing of a component, with what it is drawn with under it in code (`size="sm"`). `center`
 * sets a small part in the middle of the box; `stretch` lets a wide one run across it. A component that holds a
 * page's landmarks is drawn as a page of its own, in a frame.
 */
import type { Html } from "effect/ui/html"
import { Button } from "./Button.ts"
import { define, type Slot, type Stage } from "./Design.ts"

export const stages = ["center", "stretch", "compact"] as const satisfies ReadonlyArray<Stage>

export interface PreviewProps<M> {
  /** What the drawing is drawn with, in code. */
  readonly label?: string
  readonly stage?: Stage
  /** A page of its own: its URL, its height and its width in pixels (the box's, if left out), and its title. */
  readonly frame?: { readonly src: string; readonly height: number; readonly width?: number; readonly title: string }
  readonly children?: Slot<M>
}

export const Preview = <M>(
  h: Html.H<M>,
  { children, frame, label, stage = "center" }: PreviewProps<M>
) =>
  h.figure.attrs({ class: "preview", "data-stage": stage }).children(
    h.div.attrs({ class: "preview-stage" }).children(
      frame === undefined ? children : h.iframe.attrs({
        class: "preview-frame",
        src: frame.src,
        title: frame.title,
        loading: "lazy",
        style: `--preview-height:${frame.height}px${
          frame.width === undefined ? "" : `;--preview-width:${frame.width}px`
        }`,
        ...(frame.width === undefined ? {} : { "data-width": "set" })
      })
    ),
    label === undefined ? null : h.figcaption.attrs({ class: "preview-label" }).children(h.code(label))
  )

/** Drawings side by side, one to a row when they stretch. */
export const Previews = <M>(h: Html.H<M>, stage: Stage) => h.div.attrs({ class: "preview-grid", "data-stage": stage })

export const spec = define<PreviewProps<never>>()({
  name: "Preview",
  group: "The design page",
  summary: "The box /design draws a component in, with what it is drawn with under it.",
  variants: { stage: stages },
  props: {
    label: { type: "string", about: "What the drawing is drawn with, in code." },
    stage: {
      default: `"center"`,
      about: "A part in the middle of its box, a wide one across it, or an icon in a small box."
    },
    frame: {
      type: "{ src, height, width?, title }",
      about: "A page of its own, in a frame, for a component with landmarks."
    },
    children: { type: "content", about: "The drawing." }
  },
  stage: "stretch",
  demo: (h, { stage }) =>
    Previews(h, stage).children(
      Preview(h, {
        stage,
        label: `variant="primary"`,
        children: Button(h, { label: "Get started", href: "/guides/getting-started", variant: "primary" })
      })
    )
})
