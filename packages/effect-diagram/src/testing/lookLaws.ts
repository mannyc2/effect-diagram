/**
 * The laws of a look: it reads (`contrast`), on its own and on authors' colours; and a look that changes only paint
 * moves nothing a type draws (`paintOnly`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Color from "../Color.ts"
import * as Diagram from "../Diagram.ts"
import { rec } from "../internal/testing/doc.ts"
import { broken, failed, overModelsWith } from "../internal/testing/run.ts"
import * as Look from "../Look.ts"
import * as Patch from "../Patch.ts"
import * as Scene from "../Scene.ts"
import type * as Text from "../Text.ts"
import type { LawResult } from "./law.ts"
import type { LawOptions } from "./models.ts"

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
  return { law: "contrast", ok: true }
}

/** What of an override only paints (`Look.affects`): its palettes but their dashes, and its defs. */
const paintOf = (o: Look.Override): Look.Override => {
  const { dash: _light, ...light } = o.light ?? {}
  const { dash: _dark, ...dark } = o.dark ?? {}
  return o.defs === undefined ? { light, dark } : { light, dark, defs: o.defs }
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
    const [x, y] = [shapeOf(moved.value[0]), shapeOf(moved.value[1])]
    const fields = Array.filter(Array.dedupe([...Record.keys(x), ...Record.keys(y)]), (k) => !Patch.same(x[k], y[k]))
    return Option.some(`${moved.value[0].id} changes its ${Array.join(fields, ", ")}`)
  }
  const [p, q] = [frameOf(a), frameOf(b)]
  const changed = Array.filter(Record.keys(p), (k) => !Patch.same(p[k], q[k]))
  if (changed.length > 0) return Option.some(`the scene changes its ${Array.join(changed, ", ")}`)
  return Patch.same(Scene.parts(a), Scene.parts(b)) ? Option.none() : Option.some("the parts change")
}

/**
 * A look that changes only paint moves nothing: the type's guide example and the models `arbitrary` draws, each drawn
 * in the look (`LawOptions.look`, else `standard`) and in it with a paint-only override (the palettes but their
 * dashes, and the defs, of an override `Look.override`'s Schema draws), are drawn the same but for paint: the same
 * marks in the same places and shapes, the same size, fit, points, groups and camera, and the same parts. Only marks'
 * paint, the palette and the defs differ, so `Scene.repaint` is all such a change needs.
 */
export const paintOnly = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<LawResult, never, Text.TextMetrics> => {
  const base = options?.look ?? Look.standard
  const draw = (model: M, look: Look.Look) => Effect.map(Diagram.draw(diagram)(model, { look }), (d) => d.scene)
  return overModelsWith(
    "paintOnly",
    diagram,
    Arbitrary.map(Arbitrary.schema(Look.override), paintOf),
    { light: { accent: "#b4232c", text: "#141414" }, dark: { accent: "#ff8a5b", canvas: "#0b0b0b" } },
    ([model, paint]) =>
      Effect.gen(function*() {
        const look = Look.merge(base, paint)
        const work = Look.affects(base, look)
        if (work !== "paint" && work !== "none") {
          return yield* broken({ paint }, `a change of palettes and defs takes ${work}, not paint`)
        }
        const why = unpainted(yield* draw(model, base), yield* draw(model, look))
        if (Option.isSome(why)) return yield* broken({ model, paint }, why.value)
      }),
    options
  )
}
