/**
 * The drawing laws: drawing is total (`drawTotal`), a drawing fits or says it scrolls at every width (`fitSound`),
 * and a drawing given its own scene as `previous` is drawn the same (`nearStill`). Each checks one model at a time,
 * so a failure shrinks to the smallest model that still breaks it.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { encode, isRec, type Rec } from "../internal/testing/doc.ts"
import { broken, brokenIf, overModels, thrown, undeclared, verdict } from "../internal/testing/run.ts"
import type { LawError, LawOptions } from "./models.ts"

/** Input an LLM might still be writing: each top-level field in turn cut off, its list halved, the last part half written. */
const prefixes = (doc: Rec): Array<unknown> => {
  const keys = Record.keys(doc)
  return Array.map(keys, (key, k) => {
    const head = Record.fromEntries(Array.map(Array.take(keys, k), (x) => [x, doc[x]] as const))
    const value = doc[key]
    if (!Array.isArray(value) || value.length === 0) return head
    const n = Math.ceil(value.length / 2)
    const last = value[n - 1]
    const half = isRec(last)
      ? Record.fromEntries(Array.take(Record.toEntries(last), Math.ceil(Record.size(last) / 2)))
      : last
    return { ...head, [key]: [...Array.take(value, n - 1), half] }
  })
}

/** Input with the mistakes salvage repairs: wrong shapes, an unknown field, a duplicate, a wrong value, names of nothing. */
const mistaken = (cat: Part.Catalog, doc: Rec): Array<unknown> => [
  null,
  42,
  { ...doc, unknown: true },
  ...Array.flatMap(cat.collections, (c) => {
    const els = doc[c.key]
    if (!Array.isArray(els) || els.length === 0) return []
    const put = (v: unknown) => ({ ...doc, [c.key]: v })
    const nowhere = Array.map(els, (e) => isRec(e) ? Record.map(e, (v) => (typeof v === "string" ? "nowhere" : v)) : e)
    return [put([...els, els[0]]), put([42, ...Array.drop(els, 1)]), put(nowhere)]
  })
]

const writeJson = /*#__PURE__*/ Schema.encodeResult(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))

/**
 * Drawing never throws and always returns a scene, for valid, salvaged and prefix-streamed models at every width: the
 * last are each model's JSON text cut at each quarter, drawn by `Diagram.prefixes`, and the parts it reads, cut short.
 * Every problem on the way has a built-in code or one of the type's `codes`, at its row's severity (exempting only
 * `omitted` at `error` from a drawing that threw, which `verdict` still fails, and `dangling-ref` at `warning` for a
 * name of a layout rule that is no part).
 */
export const drawTotal = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<void, LawError, Text.TextMetrics> => {
  const unlisted = undeclared(diagram)
  const said = (drawn: Diagram.Drawn) => Option.orElse(verdict(drawn), () => unlisted(drawn.problems))
  const draw = (model: M, width?: number) =>
    Effect.map(Diagram.drawTotal(diagram, model, { look: options?.look, width }), said)
  // A salvaged model is drawn once, by this law alone: it is no draw to share.
  const drawSalvaged = (model: M) =>
    Effect.map(Diagram.drawTotal(diagram, model, { look: options?.look, width: 390 }), said)
  const streamed = (s: string) =>
    Effect.mapError(
      Stream.runCollect(Diagram.prefixes(diagram)(Stream.make(s), { look: options?.look, width: 390 })),
      (e) => ({ at: { input: s }, message: `prefixes failed: ${thrown(e)}` })
    )
  const salvage = (input: unknown) =>
    Effect.result(
      Effect.try({ try: () => Diagram.salvage(diagram, input), catch: (e) => `salvage threw ${thrown(e)}` })
    )
  return overModels("drawTotal", diagram, (model) =>
    Effect.gen(function*() {
      for (const width of [undefined, ...(options?.widths ?? [390, 1440])]) {
        const why = yield* draw(model, width)
        yield* brokenIf({ model, width }, why)
      }
      const doc = encode(diagram, model)
      for (const input of isRec(doc) ? [...mistaken(diagram.catalog, doc), ...prefixes(doc)] : []) {
        const salvaged = yield* salvage(input)
        if (Result.isFailure(salvaged)) return yield* broken({ input }, salvaged.failure)
        const listed = unlisted(salvaged.success.problems)
        const why = Option.isSome(listed) ? listed : yield* drawSalvaged(salvaged.success.model)
        yield* brokenIf({ input, salvaged: salvaged.success.model }, why)
      }
      const text = writeJson(doc)
      if (Result.isFailure(text)) return yield* broken({ model }, `does not write as JSON: ${text.failure.message}`)
      for (const q of [1, 2, 3]) {
        const input = String.slice(text.success, 0, Math.round((text.success.length * q) / 4))
        const drawn = yield* streamed(input)
        const why = drawn.length === 0
          ? Option.some("prefixes drew nothing")
          : Array.findFirst(drawn, (d) => said(d))
        yield* brokenIf({ input }, why)
      }
    }), options)
}

/**
 * Whether a part the model's own look hides by a role is the reason it has no mark: drawn without the hiding rules,
 * its marks are of a role a hiding rule picks it by.
 */
const hiddenByRole = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  roleHides: ReadonlyArray<Look.Rule>,
  unhidden: Scene.Scene
) =>
(p: Part.Ref): boolean => {
  const k = Part.key(p)
  const roles = new Set(
    Array.map(
      Array.filter(unhidden.marks, (m) => m.part === k || (m.parts !== undefined && Array.contains(m.parts, k))),
      (m) => m.role
    )
  )
  return roles.size > 0 && Array.some(roleHides, (r) => {
    const { role, ...rest } = r.when
    return role !== undefined && roles.has(role) &&
      Array.some(Part.select(diagram)(model, rest), (x) => Part.key(x) === k)
  })
}

/**
 * At every width from 320 to 1440 px (every 80, and 390 and 768), the drawing fits or reports `scrolls`, its smallest
 * text is at least `minText`, and every part of the model is drawn (a mark's `part` or `parts` names it) or reported
 * `omitted` (no silent loss), but a part the model's own look hides (a rule on the whole part, in no state) or the
 * type gives no mark by design (`Diagram.Options.unmarked`).
 */
export const fitSound = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<void, LawError, Text.TextMetrics> => {
  const look = options?.look ?? Look.standard
  const widths = options?.widths ?? [390, 768, ...Array.makeBy(15, (i) => 320 + 80 * i)]
  return overModels("fitSound", diagram, (model) =>
    Effect.gen(function*() {
      // The model's own look may set the floor, as the pipeline merges it, and hide parts: those need no mark.
      const own = isRec(model) && isRec(model["look"]) ? model["look"] : undefined
      const merged = Look.forType(Look.merge(look, own), diagram.name)
      const floor = Math.max(11, merged.metrics.minText)
      const hides = Array.filter(merged.rules, (r) => r.set.hidden === true && r.when.role === undefined)
      const roleHides = Array.filter(merged.rules, (r) => r.set.hidden === true && r.when.role !== undefined)
      const hidden = new Set(Array.flatMap(hides, (r) => Array.map(Part.select(diagram)(model, r.when), Part.key)))
      const parts = Part.select(diagram)(model, {})
      for (const width of widths) {
        const { problems, scene } = yield* Diagram.drawTotal(diagram, model, { look, width })
        const at = { model, width }
        const shown = scene.width * scene.fit.scale
        if (shown > width + 0.5 && !Array.some(problems, (p) => p.code === "scrolls")) {
          return yield* broken(at, `${shown.toFixed(1)} px wide in ${width} px, with no scrolls reported`)
        }
        const small = scene.fit.smallestText
        if (small > 0 && small < floor - 1e-9) return yield* broken(at, `text at ${small} px, under ${floor}`)
        const drawn = new Set(Array.flatMap(scene.marks, (m) => [m.part, ...(m.parts ?? [])]))
        const lost = new Set(Array.flatMap(problems, (p) => (p.code === "omitted" ? [p.at] : [])))
        const missing = Array.filter(parts, (p) => {
          const k = Part.key(p)
          return diagram.unmarked?.(model, p) !== true && options?.drawn?.(p, model) !== false && !drawn.has(k) &&
            !hidden.has(k) &&
            !lost.has(Part.pointer([p.collection, p.id]))
        })
        if (missing.length === 0) continue
        let first = Array.head(missing)
        if (roleHides.length > 0) {
          const base = { ...merged, rules: Array.filter(merged.rules, (r) => r.set.hidden !== true) }
          const stripped = isRec(model) ? Record.remove(model, "look") : model
          const clean = Schema.is(diagram.schema)(stripped) ? stripped : model
          const plain = (yield* Diagram.drawTotal(diagram, clean, { look: base, width })).scene
          first = Array.findFirst(missing, (p) => !hiddenByRole(diagram, model, roleHides, plain)(p))
        }
        if (Option.isSome(first)) {
          return yield* broken(at, `${Part.key(first.value)} is neither drawn nor reported omitted`)
        }
      }
    }), options)
}

/**
 * A drawing given its own scene as `DrawOptions.previous` is drawn the same, at every width: an edit that changes
 * nothing moves nothing, and the engines that start from the last scene start from a drawing they would make.
 */
export const nearStill = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<void, LawError, Text.TextMetrics> =>
  overModels("nearStill", diagram, (model) =>
    Effect.gen(function*() {
      for (const width of [undefined, ...(options?.widths ?? [390, 1440])]) {
        const { scene } = yield* Diagram.drawTotal(diagram, model, { look: options?.look, width })
        const again = (yield* Diagram.drawTotal(diagram, model, { look: options?.look, width, previous: scene })).scene
        if (Patch.same(again, scene)) continue
        const moved = Array.findFirst(again.marks, (m, i) => !Patch.same(m, scene.marks[i]))
        const name = Option.match(moved, { onNone: () => "the scene", onSome: (m) => m.id })
        return yield* broken({ model, width }, `drawn again from its own scene, ${name} changed`)
      }
    }), options)
