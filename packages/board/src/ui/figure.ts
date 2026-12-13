/**
 * `Figure`, a static diagram that re-forms when its box resizes: every form, switched by container queries, until the
 * box is measured, then the form for its width, moving between forms (cuts or cross-fades for a reader who asks for
 * less motion).
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Motion from "@effect-diagram/motion/Motion"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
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
import { memo, objectId } from "./memo.ts"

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

/** Option-keyed `Figure` cache per object model (#19); primitive models compute directly. */
// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const figures = /*#__PURE__*/ new WeakMap<object, Map<string, Drawing>>()

/**
 * A static diagram that re-forms (and animates) when its box resizes.
 * @stability experimental
 */
export const Figure = <M, E, Msg>(
  h: Html.H<Msg>,
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options?: Diagram.DrawOptions & {
    readonly scheme?: Look.Scheme | undefined
    /** Re-forms as cuts or cross-fades (R-CHAR-36). Default: the platform's reduced-motion preference. */
    readonly reduced?: boolean | undefined
    /**
     * The figure's key among its parent's figures: two figures in one view each need one, and a new key starts the
     * figure over. None by default.
     */
    readonly key?: string | undefined
  }
): View.Content<Msg> => {
  const compute = (): Drawing => {
    const { scheme, reduced, key: _key, ...draw } = options ?? {}
    // Measured with the bundled tables, as the server measures, so the browser's first scenes are the server's.
    const all = draw.width === undefined
      ? Diagram.responsive(diagram, model, { ...draw, min: 320, max: 1440 })
      : Effect.map(Diagram.drawTotal(diagram, model, draw), (d) => [{ from: 0, drawn: d }])
    return {
      drawings: Array.map(Effect.runSync(Effect.provideService(all, Text.TextMetrics, Text.metricsBuiltin)), (d) => ({
        from: d.from,
        scene: d.drawn.scene
      })),
      scheme,
      reduced
    }
  }
  const drawing = Predicate.isObjectOrArray(model)
    ? memo(
      memo(figures, model, () => new Map()),
      Array.join(
        Array.map([
          objectId(diagram),
          options?.look === undefined ? "" : objectId(options.look),
          options?.width ?? "",
          options?.layout === undefined ? "" : objectId(options.layout),
          options?.previous === undefined ? "" : objectId(options.previous),
          options?.scheme ?? "",
          options?.reduced ?? ""
        ], (v) => `${v}`),
        "\n"
      ),
      compute
    )
    : compute()
  return DiagramFigure(h, { key: options?.key, props: { drawing } })
}
