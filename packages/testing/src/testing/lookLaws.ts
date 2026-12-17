/**
 * The laws of a look: it reads (`contrast`), on its own and on authors' colours; and a look that changes only colours
 * moves nothing a type draws, while one that changes only defs is painted by `Scene.repaint` as a draw would
 * (`paintOnly`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Color from "@effect-diagram/scene/Color"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { isRec, rec } from "../internal/testing/doc.ts"
import { broken, brokenIf, failed, overModelsWith, passed, sharedDraw } from "../internal/testing/run.ts"
import type { LawOptions, LawResult } from "./models.ts"

/**
 * The look passes `Look.audit`, and authors' colours keep it: every CSS colour name, tinted, is a wash on which the
 * look's text and text2 keep 4.5:1 and its border and edge 3:1, in each scheme, with no problem reported.
 */
export const contrast = (look: Look.Look): LawResult => {
  const found = Look.audit(look)
  if (found.length > 0) return failed("contrast", found, Array.join(Array.map(found, (p) => p.message), "; "))
  for (const css of Color.names()) {
    const { swatch, problems } = Look.tint(look, css)
    for (const [scheme, palette] of Look.schemesOf(look)) {
      const wash = scheme === "dark" ? swatch.dark ?? swatch.light : swatch.light
      for (const [token, least] of [["text", 4.5], ["text2", 4.5], ["border", 3], ["edge", 3]] as const) {
        const ratio = Option.getOrElse(Color.ratio(palette[token], wash), () => 0)
        if (problems.length > 0 || ratio < least) {
          return failed(
            "contrast",
            { css, scheme, token, ratio },
            `${token} on ${css}'s ${scheme} tint is under ${least}:1`
          )
        }
      }
    }
  }
  return passed("contrast")
}

/** What of an override is colour: its palettes but their dashes. A type reads them as it draws, so they redraw. */
const coloursOf = (o: Look.Override): Look.Override => {
  const { dash: _light, ...light } = o.light ?? {}
  const { dash: _dark, ...dark } = o.dark ?? {}
  return { light, dark }
}

/** A mark but its paint: where it is and what shape, its text, its part and its groups. */
const shapeOf = (m: Scene.Mark) => {
  const { paint: _paint, ...shape } = m
  return rec(shape)
}

/** A scene but its marks, palette and defs: its size, fit, points, groups but the defs they name, and camera. */
const frameOf = (s: Scene.Scene) => ({
  width: s.width,
  height: s.height,
  form: s.fit.form,
  scale: s.fit.scale,
  points: s.points,
  camera: s.camera,
  groups: Array.map(s.groups ?? [], ({ blend: _blend, effect: _effect, ...g }) => g)
})

/** Where a scene drawn in a look that only paints differs from the first beyond paint. */
const unpainted = (a: Scene.Scene, b: Scene.Scene): Option.Option<string> => {
  if (a.marks.length !== b.marks.length) return Option.some(`${b.marks.length} marks, not ${a.marks.length}`)
  const moved = Array.findFirst(Array.zip(a.marks, b.marks), ([m, n]) => !Patch.same(shapeOf(m), shapeOf(n)))
  if (Option.isSome(moved)) {
    const x = shapeOf(moved.value[0])
    const y = shapeOf(moved.value[1])
    const fields = Array.filter(Array.dedupe([...Record.keys(x), ...Record.keys(y)]), (k) => !Patch.same(x[k], y[k]))
    return Option.some(`${moved.value[0].id} changes its ${Array.join(fields, ", ")}`)
  }
  const p = frameOf(a)
  const q = frameOf(b)
  const changed = Array.filter(Record.keys(p), (k) => !Patch.same(p[k], q[k]))
  if (changed.length > 0) return Option.some(`the scene changes its ${Array.join(changed, ", ")}`)
  return Patch.same(Scene.parts(a), Scene.parts(b)) ? Option.none() : Option.some("the parts change")
}

/** Where a scene repainted in a look differs from one drawn in it: its marks, paint and all, its defs, its frame, its swatches. */
const unrepainted = (a: Scene.Scene, b: Scene.Scene): Option.Option<string> => {
  if (a.marks.length !== b.marks.length) return Option.some(`${a.marks.length} marks, not ${b.marks.length}`)
  const off = Array.findFirst(Array.zip(a.marks, b.marks), ([m, n]) => !Patch.same(rec(m), rec(n)))
  if (Option.isSome(off)) {
    const x = rec(off.value[0])
    const y = rec(off.value[1])
    const fields = Array.filter(Array.dedupe([...Record.keys(x), ...Record.keys(y)]), (k) => !Patch.same(x[k], y[k]))
    return Option.some(`${off.value[0].id} keeps its ${Array.join(fields, ", ")} from before`)
  }
  if (!Patch.same(a.defs, b.defs)) return Option.some("the defs are not the draw's")
  const p = frameOf(a)
  const q = frameOf(b)
  const changed = Array.filter(Record.keys(p), (k) => !Patch.same(p[k], q[k]))
  if (changed.length > 0) return Option.some(`the scene's ${Array.join(changed, ", ")} differ`)
  // A repaint keeps every swatch it had (`Scene.repaint`), so it may hold more than a draw names, but not other ones.
  const stale = Array.findFirst(Record.toEntries(b.palette), ([k, s]) => !Patch.same(a.palette[k], s))
  return Option.map(stale, ([k]) => `the swatch ${k} is not the draw's`)
}

const OverrideArbitrary = /*#__PURE__*/ Arbitrary.schema(Look.OverrideSchema)

/**
 * Colours move nothing, and defs only paint. The type's guide example and the models `arbitrary` draws are each drawn
 * in the look (`LawOptions.look`, else `standard`), and in it with an override `Look.OverrideSchema`'s Schema draws:
 *
 * - its palettes but their dashes are drawn the same but for paint: the same marks in the same places and shapes, the
 *   same size, fit, points, groups and camera, and the same parts. A type reads the palette as it draws (a rim where a
 *   slice meets a canvas of its colour, text that reads on its fill), so `Look.affects` calls such a change "redraw";
 * - its defs alone are a change `Look.affects` calls "paint", and `Scene.repaint` of the first scene, in the new look
 *   as the model and the type refine it, is the scene a draw in it gives: the same marks, paint and all, the same defs and frame, and every swatch the draw
 *   has.
 */
export const paintOnly = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<LawResult, never, Text.TextMetrics> => {
  const base = options?.look ?? Look.standard
  const draw = (model: M, look: Look.Look) => Effect.map(Diagram.drawTotal(diagram, model, { look }), (d) => d.scene)
  // The base look's drawing is the other laws' too; a recoloured or restyled look is this law's alone.
  const drawBase = (model: M) => Effect.map(sharedDraw(diagram, model, { look: base }), (d) => d.scene)
  return overModelsWith(
    "paintOnly",
    diagram,
    Arbitrary.map(OverrideArbitrary, (o) => ({ colours: coloursOf(o), defs: o.defs })),
    {
      colours: { light: { accent: "#b4232c", text: "#141414" }, dark: { accent: "#ff8a5b", canvas: "#0b0b0b" } },
      defs: {
        effects: { "shadow-md": { _tag: "Blur", radius: 1 }, "glow-accent": { _tag: "Glow", blur: 2, color: "danger" } }
      }
    },
    ([model, { colours, defs }]) =>
      Effect.gen(function*() {
        const before = yield* drawBase(model)
        const recoloured = Look.merge(base, colours)
        const work = Look.affects(base, recoloured)
        if (work === "layout") return yield* broken({ colours }, "a change of palettes takes layout")
        const moved = unpainted(before, yield* draw(model, recoloured))
        yield* brokenIf({ model, colours }, moved)
        if (defs === undefined) return
        const restyled = Look.merge(base, { defs })
        const paint = Look.affects(base, restyled)
        if (paint !== "paint" && paint !== "none") {
          return yield* broken({ defs }, `a change of defs takes ${paint}, not paint`)
        }
        // Repainted in the look the model is drawn in: its own `look` field over the new look, and its type's.
        const own = isRec(model) && isRec(model["look"]) ? model["look"] : undefined
        const painted = Scene.repaint(before, Look.forType(Look.merge(restyled, own), diagram.name))
        const stale = unrepainted(painted, yield* draw(model, restyled))
        yield* brokenIf({ model, defs }, stale)
      }),
    options
  )
}
