/**
 * `Figure`, a static diagram that re-forms when its box resizes: every form, switched by container queries, until the
 * box is measured, then the form for its width, moving between forms (cuts or cross-fades for a reader who asks for
 * less motion). It takes the forms already drawn, as `Responsive` does: the host draws them in its own Effect
 * (`Diagram.responsive`), under its own measure, and the view runs none.
 */
import * as Transition from "@effect-diagram/morph/Transition"
import * as Motion from "@effect-diagram/motion/Motion"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { Mount, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { attrThemeStyle, forms } from "./drawing/forms.ts"
import { svgOf } from "./drawing/marks.ts"
import { said } from "./drawing/said.ts"
import { keyed, memo, memoAll } from "./memo.ts"

interface Drawing {
  readonly drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
  readonly scheme: Look.Scheme | undefined
  readonly reduced: boolean | undefined
}
const isDrawing = (u: unknown): u is Drawing => Predicate.hasProperty(u, "drawings")

/** The form for a width: the last whose range starts at or under it. */
const formAt = (d: Drawing, width: number) =>
  Option.getOrElse(Array.findLastIndex(d.drawings, (x, i) => i === 0 || x.from <= width), () => -1)

/** Memoized `Transition.between` pairs so `FigureView` never re-pairs outlines on every 16 ms frame (#24). */
// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const figureTweens = /*#__PURE__*/ new WeakMap<
  Scene.Scene,
  WeakMap<Scene.Scene, { readonly full: Transition.Transition; reduced?: Transition.Transition }>
>()
const figureTweenOf = (from: Scene.Scene, to: Scene.Scene, isReduced: boolean): Transition.Transition => {
  const entry = memo(
    memo(figureTweens, from, () => new WeakMap()),
    to,
    (): { readonly full: Transition.Transition; reduced?: Transition.Transition } => ({
      full: Transition.between(from, to, { duration: 200 })
    })
  )
  if (!isReduced) return entry.full
  return (entry.reduced ??= Motion.reduced(entry.full))
}

const DiagramFigureProps = /*#__PURE__*/ Schema.Struct({
  drawing: /*#__PURE__*/ Schema.declare(isDrawing, { expected: "drawing" })
})
const DiagramFigureModel = /*#__PURE__*/ Schema.Struct({
  form: /*#__PURE__*/ Schema.optional(Schema.Finite),
  from: /*#__PURE__*/ Schema.optional(Schema.Finite),
  t: Schema.Finite,
  reduced: Schema.Boolean
})
const DiagramFigureMessage = /*#__PURE__*/ UiSchema.TaggedEnum({
  MeasuredFigure: { width: Schema.Finite, reduced: Schema.Boolean },
  TickedFrame: { delta: Schema.Finite }
})

/** What the figure's box reports: its width, and whether the reader asks for less motion. */
interface Measured {
  readonly width: number
  readonly reduced: boolean
}

/** The figure's box: its width, and whether the reader asks for less motion. */
const MeasureFigure = /*#__PURE__*/ Mount.makeStream(
  "MeasureFigure",
  {},
  (node: unknown) =>
    Stream.callback<Measured>((queue) => {
      if (typeof ResizeObserver === "undefined" || !(node instanceof HTMLElement)) return Effect.void
      const reduced = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
      const observer = new ResizeObserver((entries) => {
        const width = Math.round(entries[0]?.contentRect.width ?? 0)
        if (width > 0) Queue.offerUnsafe(queue, { width, reduced: reduced() })
      })
      return Effect.acquireRelease(
        Effect.sync(() => observer.observe(node)),
        () => Effect.sync(() => observer.disconnect())
      )
    })
)

const DiagramFigure = /*#__PURE__*/ Html.component({
  name: "DiagramFigure",
  props: DiagramFigureProps,
  model: DiagramFigureModel,
  message: DiagramFigureMessage
}).make({
  init: () => ({ t: 0, reduced: false }),
  update: {
    MeasuredFigure: ($, { width, reduced }) => {
      const form = formAt($.props.drawing, width)
      const nextReduced = $.props.drawing.reduced ?? reduced
      // Keep any in-flight tween alive when resizing within the same breakpoint.
      if (form === $.model.form) return nextReduced === $.model.reduced ? $.model : $.evolve({ reduced: nextReduced })
      const moving = $.model.form !== undefined
      return $.evolve({ form, from: moving ? $.model.form : undefined, t: 0, reduced: nextReduced })
    },
    TickedFrame: ($, { delta }) => {
      const t = $.model.t + Math.min(delta, 100)
      return $.evolve({ t, from: (from) => (t >= 200 ? undefined : from) })
    }
  },
  subscriptions: (
    $
  ) => [
    $.model.from !== undefined &&
    HtmlSubscription.onAnimationFrame((delta) => DiagramFigureMessage.TickedFrame({ delta }))
  ],
  view: (h, model) => {
    const { drawings, scheme } = h.props.drawing
    const to = drawings[model.form ?? -1]?.scene
    const from = drawings[model.from ?? -1]?.scene
    const shown = from !== undefined && to !== undefined
      ? figureTweenOf(from, to, model.reduced).at(model.t)
      : to
    const last = drawings.at(-1)
    return h.div.attrs({ class: "ed-figure", style: "container-type:inline-size" })
      .onMount(
        MeasureFigure().pipe(Mount.map(({ width, reduced }) => DiagramFigureMessage.MeasuredFigure({ width, reduced })))
      )
      .children(
        shown === undefined ? forms(h, drawings, { scheme }) : svgOf(h, shown, { scheme, fill: true }),
        attrThemeStyle(h, scheme),
        shown === undefined && last !== undefined && said(h, last.scene)
      )
  }
})

/** The forms a figure moves between, each from a width up: what `Diagram.responsive` draws, or one drawing from 0. */
export type Forms = ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>

/** How a figure is shown. */
export interface FigureOptions {
  readonly scheme?: Look.Scheme | undefined
  /** Re-forms as cuts or cross-fades (R-CHAR-36). Default: the platform's reduced-motion preference. */
  readonly reduced?: boolean | undefined
  /**
   * The figure's key among its parent's figures: two figures in one view each need one, and a new key starts the
   * figure over. None by default.
   */
  readonly key?: string | undefined
}

// Benign memo (PAT-19): a pure function of its keys, so a copy or a proxy of a key only misses the cache.
/** A figure's props, made once for its forms and how it is shown. */
const shownAs = /*#__PURE__*/ keyed<Drawing>()

/**
 * A static diagram that re-forms (and animates) when its box resizes, from the forms the host drew
 * (`Diagram.responsive`'s, each as `{ from, scene }`; one drawing from 0 for a figure of one form): the view draws
 * none and runs no Effect, so a draw that waits (a face to load, a solver elsewhere) stays in the host's own Effect.
 * @stability experimental
 */
export const Figure = <Msg>(h: Html.H<Msg>, forms: Forms, options?: FigureOptions): View.Content<Msg> => {
  const drawing = memoAll(shownAs, [forms, options?.scheme, options?.reduced], () => ({
    drawings: forms,
    scheme: options?.scheme,
    reduced: options?.reduced
  }))
  return DiagramFigure(h, { key: options?.key, props: { drawing } })
}
