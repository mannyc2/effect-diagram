/**
 * A drawing in a box the reader narrows, as a phone or a tablet gives a drawing less room: the drawing changes form
 * each time the box crosses one of its edges, and keeps its size, so its words never shrink. The box is the drawing's
 * container, so the drawing's own container queries (`Responsive`) choose its form; the slider in the bar sets the
 * box's width (islands/roomWidth.ts, plain DOM), never past the room the page gives the box. The slider shows only
 * where the box has room to cross an edge, and the box's edge is drawn only while it shows: with no script, or on a
 * phone, the room is a plate like any other. When the room names its forms' file, each change of form plays once the
 * slider has moved (islands/RoomMorph.ts).
 */
import type * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type { Html } from "effect/ui/html"
import { define, type Slot } from "./Design.ts"
import { formsDrawing, samples } from "./samples.ts"

/** The narrowest the slider goes: a small phone's width. */
export const narrowest = 320

/** A drawing's forms, as `Responsive` draws them: each shown from the width it starts at. */
type Forms = ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>

/** The widest of a drawing's forms, as `Responsive` sizes it: the widest a room's box goes. */
export const widestOf = (forms: Forms): number =>
  Number.ReducerMax.combineAll(Array.map(forms, (f) => f.scene.width * f.scene.fit.scale))

/** The widths at which a drawing takes another form, narrowest first: the edges a room's box can cross. */
export const edgesOf = (forms: Forms): ReadonlyArray<number> =>
  Array.sort(Array.map(forms, (f) => f.from), Number.Order).slice(1)

export interface RoomProps<M> {
  /** The box's id: the slider and the morph find the box by it. */
  readonly id: string
  /** What the drawing shows, in the bar beside the slider. */
  readonly caption: string
  /** The widest the box goes, in px: the drawing's widest form (`widestOf`). */
  readonly widest: number
  /** The widths, in px, at which the drawing takes another form (`edgesOf`). */
  readonly edges: ReadonlyArray<number>
  /** The forms' file, which a change of form plays between; without one, a change of form cuts. */
  readonly forms?: string
  /** The drawing, its forms under container queries. */
  readonly children: Slot<M>
}

export const Room = <M>(h: Html.H<M>, { caption, children, edges, forms, id, widest }: RoomProps<M>) => {
  const width = Math.ceil(widest)
  return h.figure.attrs({
    class: "room",
    "data-edges": Array.join(Array.map(edges, (e) => `${e}`), " "),
    ...(forms === undefined ? {} : { "data-forms": forms })
  }).children(
    h.div.attrs({ class: "room-stage" }).children(
      h.div.attrs({ class: "room-box", id, style: `--room-widest:${width}px` }).children(children)
    ),
    h.figcaption.attrs({ class: "room-bar" }).children(
      h.span.attrs({ class: "room-caption" }).children(caption),
      h.span.attrs({ class: "room-control", hidden: "" }).children(
        h.label.attrs({ for: `${id}-width` }).children("Width"),
        h.input.attrs({
          class: "room-slider",
          id: `${id}-width`,
          type: "range",
          min: `${narrowest}`,
          max: `${width}`,
          step: "1",
          value: `${width}`,
          "aria-controls": id
        }),
        h.output.attrs({ class: "room-width", for: `${id}-width` }).children(`${width} px`)
      )
    )
  )
}

export const spec = define<RoomProps<never>>()({
  name: "Room",
  group: "Components",
  summary: "A drawing in a box the reader narrows, which changes form instead of shrinking.",
  variants: {},
  props: {
    id: { type: "string", about: "The box's id: the slider and the morph find the box by it." },
    caption: { type: "string", about: "What the drawing shows, beside the slider." },
    widest: { type: "number", about: "The widest the box goes, in px: the drawing's widest form (`widestOf`)." },
    edges: {
      type: "ReadonlyArray<number>",
      about: "Where the drawing takes another form, in px (`edgesOf`): the slider shows only if the box can cross one."
    },
    forms: {
      type: "string",
      about: "The forms' file, which a change of form plays between once the slider moves; without it, forms cut."
    },
    children: { type: "content", about: "The drawing, its forms under container queries (`Responsive`)." }
  },
  stage: "stretch",
  demo: (h, _, id) =>
    Room(h, {
      id,
      caption: samples.flowchart.title,
      widest: widestOf(samples.flowchart.forms()),
      edges: edgesOf(samples.flowchart.forms()),
      children: formsDrawing(h, samples.flowchart)
    })
})
