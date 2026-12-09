/**
 * `Figure`, a static diagram that re-forms when its box resizes: every form, switched by container queries, until the
 * box is measured, then the form for its width, moving between forms (cuts or cross-fades for a reader who asks for
 * less motion).
 */
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { Mount, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import * as Diagram from "../Diagram.ts"
import type * as Look from "../Look.ts"
import * as Motion from "../Motion.ts"
import type * as Scene from "../Scene.ts"
import * as Text from "../Text.ts"
import { attrThemeStyle, forms } from "./drawing/forms.ts"
import { svgOf } from "./drawing/marks.ts"
import { said } from "./drawing/said.ts"
import { memo, objectId } from "./memo.ts"

interface Drawing {
  readonly drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
  readonly scheme: Look.Scheme | undefined
  readonly reduced: boolean | undefined
}
const isDrawing = (u: unknown): u is Drawing => typeof u === "object" && u !== null && "drawings" in u

/** The form for a width: the last whose range starts at or under it. */
const formAt = (d: Drawing, width: number) => d.drawings.findLastIndex((x, i) => i === 0 || x.from <= width)

/** Memoized `Motion.between` pairs so `FigureView` never re-pairs outlines on every 16 ms frame (#24). */
const figureTweens = /*#__PURE__*/ new WeakMap<
  Scene.Scene,
  WeakMap<Scene.Scene, { readonly full: Motion.Transition; reduced?: Motion.Transition }>
>()
const figureTweenOf = (from: Scene.Scene, to: Scene.Scene, isReduced: boolean): Motion.Transition => {
  const entry = memo(
    memo(figureTweens, from, () => new WeakMap()),
    to,
    (): { readonly full: Motion.Transition; reduced?: Motion.Transition } => ({
      full: Motion.between(from, to, { duration: 200 })
    })
  )
  if (!isReduced) return entry.full
  return (entry.reduced ??= Motion.reduced(entry.full))
}

const FigureMessage = /*#__PURE__*/ UiSchema.TaggedEnum({
  Resized: { width: Schema.Finite, reduced: Schema.Boolean },
  Ticked: { delta: Schema.Finite }
})

const FigureView = /*#__PURE__*/ Html.component({
  name: "DiagramFigure",
  props: /*#__PURE__*/ Schema.Struct({ drawing: /*#__PURE__*/ Schema.declare(isDrawing, { expected: "drawing" }) }),
  model: /*#__PURE__*/ Schema.Struct({
    form: /*#__PURE__*/ Schema.optional(Schema.Finite),
    from: /*#__PURE__*/ Schema.optional(Schema.Finite),
    t: Schema.Finite,
    reduced: Schema.Boolean
  }),
  message: FigureMessage
}).make({
  init: () => ({ t: 0, reduced: false }),
  update: {
    Resized: ($, { width, reduced }) => {
      const form = formAt($.props.drawing, width)
      const nextReduced = $.props.drawing.reduced ?? reduced
      // Keep any in-flight tween alive when resizing within the same breakpoint.
      if (form === $.model.form) return nextReduced === $.model.reduced ? $.model : $.evolve({ reduced: nextReduced })
      const moving = $.model.form !== undefined
      return $.evolve({ form, from: moving ? $.model.form : undefined, t: 0, reduced: nextReduced })
    },
    Ticked: ($, { delta }) => {
      const t = $.model.t + Math.min(delta, 100)
      return $.evolve({ t, from: (from) => (t >= 200 ? undefined : from) })
    }
  },
  subscriptions: (
    $
  ) => [$.model.from !== undefined && HtmlSubscription.onAnimationFrame((delta) => FigureMessage.Ticked({ delta }))],
  view: (h, model) => {
    const { drawings, scheme } = h.props.drawing
    const to = drawings[model.form ?? -1]?.scene
    const from = drawings[model.from ?? -1]?.scene
    const shown = from !== undefined && to !== undefined
      ? figureTweenOf(from, to, model.reduced).at(model.t)
      : to
    const last = drawings.at(-1)
    return h.div.attrs({ class: "ed-figure", style: "container-type:inline-size" }).onMount(Measure()).children(
      shown === undefined ? forms(h, drawings, { scheme }) : svgOf(h, shown, { scheme, fill: true }),
      attrThemeStyle(h, scheme),
      shown === undefined && last !== undefined && said(h, last.scene)
    )
  }
})

/** The figure's box: its width, and whether the reader asks for less motion. */
const Measure = /*#__PURE__*/ Mount.makeStream(
  "FigureMeasure",
  {},
  (node: unknown) =>
    Stream.callback<typeof FigureMessage.Type>((queue) => {
      if (typeof ResizeObserver === "undefined" || !(node instanceof HTMLElement)) return Effect.void
      const reduced = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
      const observer = new ResizeObserver((entries) => {
        const width = Math.round(entries[0]?.contentRect.width ?? 0)
        if (width > 0) Queue.offerUnsafe(queue, FigureMessage.Resized({ width, reduced: reduced() }))
      })
      return Effect.acquireRelease(
        Effect.sync(() => observer.observe(node)),
        () => Effect.sync(() => observer.disconnect())
      )
    })
)

/** Option-keyed `Figure` cache per object model (#19); primitive models compute directly. */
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
  }
): View.Content<Msg> => {
  const compute = (): Drawing => {
    const { scheme, reduced, ...draw } = options ?? {}
    // Measured with the bundled tables, as the server measures, so the browser's first scenes are the server's.
    const all = draw.width === undefined
      ? Diagram.responsive(diagram)(model, { ...draw, min: 320, max: 1440 })
      : Effect.map(Diagram.draw(diagram)(model, draw), (d) => [{ from: 0, drawn: d }])
    return {
      drawings: Effect.runSync(Effect.provideService(all, Text.TextMetrics, Text.metricsBuiltin)).map((d) => ({
        from: d.from,
        scene: d.drawn.scene
      })),
      scheme,
      reduced
    }
  }
  const drawing = typeof model === "object" && model !== null
    ? memo(
      memo(figures, model, () => new Map()),
      [
        objectId(diagram),
        options?.look === undefined ? "" : objectId(options.look),
        options?.width ?? "",
        options?.layout === undefined ? "" : objectId(options.layout),
        options?.previous === undefined ? "" : objectId(options.previous),
        options?.scheme ?? "",
        options?.reduced ?? ""
      ].join("\n"),
      compute
    )
    : compute()
  return FigureView(h, { props: { drawing } })
}
