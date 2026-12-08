/**
 * `effect-diagram/testing`: deterministic measuring, random valid models from the catalog, and laws every type
 * must pass. Every built-in type runs the laws in CI over generated models and over its examples; the docs app's
 * examples are tests too.
 *
 * Laws:
 * - `drawTotal`: drawing never throws, for any valid model and for salvaged and prefix-streamed input (`Diagram.prefixes`),
 *   and every problem on the way has a built-in code or one the type lists in its `codes`, at its code's severity
 *   (exempting only the two declared refusals: `omitted` at `error` from a drawing that threw, and `unsupported` at
 *   `error` from a write refusal).
 * - `roundTrip`: decode then encode is stable for every codec (Mermaid, line form, data formats).
 * - `patchInverse`: applying a diff then its inverse gives back the model.
 * - `fitSound`: at every width from 320 to 1440 px the drawing fits or reports `scrolls`, keeps its text at the
 *   floor, and draws every part or reports it `omitted`, but a part the model's own look hides.
 * - `layoutHonest`: every layout rule is honoured or reported `unhonored`, `unmet`, `clash` or `pin-against-flow` at
 *   its pointer.
 * - `nearStill`: a drawing given its own scene as `previous` is drawn the same: an edit of nothing moves nothing.
 * - `corpus`: every one of the 522 Mermaid corpus examples of a type reads, writes and reads back equal, and
 *   draws, with no code the type does not list. Fidelity per type is a budget (j1: the four designs hold 30-42 of 55
 *   hard-type examples).
 * - `dragFeel`: the feel laws of the type's drags (U-drag-algebra), by a drag fuzzer with no browser.
 *
 * `TestSession` drives the headless `Board` as a hand drives a view, with time on the TestClock. `TestAgent`, the
 * agent verbs on a TestSession, is its own entry (`effect-diagram/testing/agent`), so only the tests that use it load
 * the verbs.
 *
 * Step 2 builds the first three, `layoutHonest`, `arbitrary` and the fixed measure, step 6 `corpus` and the line
 * form's round trip in `laws`, and step 5 `fitSound`, with every law drawing through `Diagram.draw`.
 *
 * The test kits (U-recommended): `geometry` checks where a part is drawn, on the scene shown; `edits` makes random
 * valid edits of a model, for property tests of an app's own edit handling; `TestMotion` plays a motion on the
 * TestClock and reads the scene on screen at any moment; `snapshot` writes a scene as stable text for snapshot tests.
 *
 * `arbitrary`, `roundTrip` and `edits` expose `effect/Arbitrary`, which Effect 4 marks unstable, so they and the
 * module are tagged unstable; the module is reached by its path, never through the root barrel.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Color from "../Color.ts"
import * as Data from "../Data.ts"
import * as Diagram from "../Diagram.ts"
import type * as Drag from "../Drag.ts"
import * as Looks from "../internal/look/look.ts"
import * as Palettes from "../internal/look/palettes.ts"
import * as Check from "../internal/model/check.ts"
import * as Keys from "../internal/model/keys.ts"
import * as PlainPatch from "../internal/model/patch.ts"
import type * as Layout from "../Layout.ts"
import * as Look from "../Look.ts"
import * as Mermaid from "../Mermaid.ts"
import * as Part from "../Part.ts"
import * as Patch from "../Patch.ts"
import * as Problem from "../Problem.ts"
import * as Scene from "../Scene.ts"
import * as Text from "../Text.ts"
import * as Feel from "./drag.ts"
import type { LawResult } from "./law.ts"

export type { LawResult } from "./law.ts"

/** The headless `Board` driven with no Effect UI, on the TestClock: presses, drags, keys, resizes and frames. */
export * as TestSession from "./session.ts"

const fixedMeasure = (advance: number): Text.Measure => (run) => {
  const { lineHeight = 1.2, size } = run.font
  const width = (line: string) => ([...line].length * advance * size) / 16
  const lines: Array<string> = []
  for (const p of run.text.split("\n")) {
    let line = ""
    for (const w of p.split(" ")) {
      const next = line ? `${line} ${w}` : w
      if (line && run.maxWidth !== undefined && width(next) > run.maxWidth) {
        lines.push(line)
        line = w
      } else line = next
    }
    lines.push(line)
  }
  const max = Math.max(1, run.maxLines ?? lines.length)
  const kept = lines.length > max ? [...lines.slice(0, max - 1), `${lines[max - 1]}…`] : lines
  const widths = kept.map(width)
  const height = kept.length * size * lineHeight
  return { width: Math.max(0, ...widths), height, ascent: size * 0.9, lines: kept, widths, truncated: kept !== lines }
}

const fixed = (advance: number) => Text.TextMetrics.of({ prepare: () => Effect.succeed(fixedMeasure(advance)) })

/**
 * Deterministic fixed-advance `TextMetrics` test service (8 px at 16 px by default),
 * following `effect/testing/TestClock` (`make` + `layer`).
 */
export const TestTextMetrics = {
  make: (advance = 8): Text.TextMetrics["Service"] => fixed(advance),
  layer: (advance = 8): Layer.Layer<Text.TextMetrics> => Layer.succeed(Text.TextMetrics, fixed(advance))
} as const

/** Alias for `TestTextMetrics.layer`. */
export const fixedText = (advance = 8): Layer.Layer<Text.TextMetrics> => Layer.succeed(Text.TextMetrics, fixed(advance))

const encode = <M, E>(diagram: Diagram.Diagram<M, E>, model: M): unknown => Check.encode(diagram, model)

/**
 * Applies the first error's fix until none is left: a duplicate is renamed, a reference retargets to the nearest id
 * however many edits away (a random name is rarely within a fix's reach, and removals would leave few references).
 */
const connect = <M, E>(diagram: Diagram.Diagram<M, E>, doc: unknown): unknown => {
  const colls = diagram.collections
  for (let round = 0; round < 100; round++) {
    const fix = Check.problems(diagram, doc, undefined, Infinity).problems.find((p) => Problem.isError(p) && p.fix)?.fix
    const next = fix && PlainPatch.apply(colls, doc, fix)
    if (!next || !("doc" in next)) break
    doc = next.doc
  }
  return doc
}

/** A lone surrogate: a high one with no low one after it, or a low one with no high one before it. */
const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

/** Every string in an encoded model, keys too, as well-formed UTF-16: a lone surrogate becomes `?`. */
const wellFormed = (u: unknown): unknown =>
  typeof u === "string"
    ? u.replace(LONE, "?")
    : Array.isArray(u)
    ? u.map(wellFormed)
    : Keys.isRec(u)
    ? Object.fromEntries(Object.entries(u).map(([k, v]) => [wellFormed(k), wellFormed(v)]))
    : u

/**
 * Random valid models of a type, with references that resolve, from the catalog: the Schema draws a model, the
 * checker's own fixes connect its references, and only models that check stay. Every string is well-formed UTF-16:
 * the Schema's strings include lone surrogates (Effect's string edge cases, and its shrinks), which no reader or
 * writer is given, so each becomes `?` (U+FFFD, which `String.prototype.toWellFormed` writes, is not in the face).
 * @stability unstable
 */
export const arbitrary = <M, E>(diagram: Diagram.Diagram<M, E>): Arbitrary.Arbitrary<M> =>
  Arbitrary.schema(diagram).pipe(
    Arbitrary.filterMap((model) => Check.check(diagram, connect(diagram, wellFormed(encode(diagram, model)))))
  )

export interface LawOptions {
  readonly runs?: number | undefined
  readonly widths?: ReadonlyArray<number> | undefined
  readonly look?: Look.Look | undefined
  /** The models to check, salvaged first; absent, the type's guide example and `runs` models from `arbitrary`. */
  readonly models?: ReadonlyArray<unknown> | undefined
  /** The parts `fitSound` expects a mark for (an untitled bar series draws as its rows' bars); absent, every part. */
  readonly drawn?: ((part: Part.Ref, model: unknown) => boolean) | undefined
}

const failed = (law: string, counterexample: unknown, message: string): LawResult => (
  { law, ok: false, counterexample, message }
)

const thrown = (e: unknown): string => (e instanceof Error ? `${e.name}: ${e.message}` : String(e))

const runLaw = <E, R>(
  law: string,
  body: (fail: (at: unknown, message: string) => LawResult) => Effect.Effect<LawResult | void, E, R>
): Effect.Effect<LawResult, never, R> =>
  body((at, message) => failed(law, at, message)).pipe(
    Effect.map((r) => r ?? { law, ok: true }),
    Effect.catch((e) => Effect.succeed(failed(law, undefined, thrown(e))))
  )

/**
 * The guide example and generated models, each with any look of its own: `Look.override`'s ranges keep a generated
 * look one a real page could write, and the pipeline merges it as it merges any model's look.
 */
const samples = <M, E>(diagram: Diagram.Diagram<M, E>, options: LawOptions | undefined) => {
  if (options?.models !== undefined) return Effect.succeed(options.models.map((m) => Diagram.salvage(diagram)(m).model))
  const first = Schema.is(diagram)(diagram.guide.example) ? [diagram.guide.example] : []
  return Arbitrary.sampleEffect(arbitrary(diagram), { count: options?.runs ?? 50, seed: 1, size: 8 }).pipe(
    Effect.map((models) => [...first, ...models])
  )
}

/** A failure's problems in one line. */
const explain = (e: Problem.DiagramError): string =>
  e.reason._tag === "TooLarge"
    ? `${e.reason.actual} ${e.reason.limit}, past ${e.reason.max}`
    : e.reason.problems.map((p) => `${p.code} at ${p.at || "/"}: ${p.message}`).join("; ")

/** Input an LLM might still be writing: each top-level field in turn cut off, its list halved, the last part half written. */
const prefixes = (doc: Keys.Rec): Array<unknown> =>
  Object.keys(doc).map((key, k, keys) => {
    const head = Object.fromEntries(keys.slice(0, k).map((x) => [x, doc[x]]))
    const value = doc[key]
    if (!Array.isArray(value) || value.length === 0) return head
    const n = Math.ceil(value.length / 2)
    const last = value[n - 1]
    const half = Keys.isRec(last)
      ? Object.fromEntries(Object.entries(last).slice(0, Math.ceil(Object.keys(last).length / 2)))
      : last
    return { ...head, [key]: [...value.slice(0, n - 1), half] }
  })

/** Input with the mistakes salvage repairs: wrong shapes, an unknown field, a duplicate, a wrong value, names of nothing. */
const broken = (cat: Part.Catalog, doc: Keys.Rec): Array<unknown> => [
  null,
  42,
  { ...doc, unknown: true },
  ...cat.collections.flatMap((c) => {
    const els = doc[c.key]
    if (!Array.isArray(els) || els.length === 0) return []
    const put = (v: unknown) => ({ ...doc, [c.key]: v })
    const nowhere = els.map((e) =>
      Keys.isRec(e)
        ? Object.fromEntries(Object.entries(e).map(([k, v]) => [k, typeof v === "string" ? "nowhere" : v]))
        : e
    )
    return [put([...els, els[0]]), put([42, ...els.slice(1)]), put(nowhere)]
  })
]

/** What a door reports for a drawing that threw. */
const threw = (p: Problem.Problem): boolean => p.code === "omitted" && p.severity === "error"
const allowed = (p: Problem.Problem, w: boolean) =>
  threw(p) || (w && p.code === "unsupported" && p.severity === "error")

/**
 * The first problem whose code is neither one of the built-in codes nor one the type declares in its `codes`, or that
 * comes at another severity than its code's row: a type raises only codes the docs, the agent guide and `guide` can
 * list, each at its row's severity. Exempts only the two declared refusals that carry a warning code at `error`:
 * `unsupported` from a write refusal (`writing: true`, e.g. `Mermaid.write`) and `omitted` from a drawing that threw.
 */
const undeclared = <M, E>(diagram: Diagram.Diagram<M, E>) => {
  const rows = new Map([...Problem.codes, ...diagram.codes].map((c) => [c.code, c.severity]))
  return (problems: ReadonlyArray<Problem.Problem>, writing = false): string | undefined => {
    const p = problems.find((q) => !allowed(q, writing) && rows.get(q.code) !== q.severity)
    if (!p) return undefined
    const row = rows.get(p.code)
    const why = row
      ? `is at ${p.severity}, not its code's ${row}: ${p.message}`
      : `is no built-in code and not in ${diagram.name}'s codes`
    return `${p.code} at ${p.at || "/"} ${why}`
  }
}

/** Why a drawing is no drawing: it threw, or its size is not finite. */
const verdict = ({ problems, scene }: Diagram.Drawn): string | undefined =>
  problems.find(threw)?.message ??
    (Number.isFinite(scene.width) && Number.isFinite(scene.height) ? undefined : "no scene with a finite size")

const writeJson = /*#__PURE__*/ Schema.encodeSync(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))

/**
 * Drawing never throws and always returns a scene, for valid, salvaged and prefix-streamed models at every width: the
 * last are each model's JSON text cut at each quarter, drawn by `Diagram.prefixes`, and the parts it reads, cut short.
 * Every problem on the way has a built-in code or one of the type's `codes`, at its row's severity (exempting only
 * `omitted` at `error` from a drawing that threw, which `verdict` still fails).
 */
export const drawTotal = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<LawResult, never, Text.TextMetrics> => {
  const unlisted = undeclared(diagram)
  const said = (drawn: Diagram.Drawn) => verdict(drawn) ?? unlisted(drawn.problems)
  const draw = (model: M, width?: number) =>
    Effect.map(Diagram.draw(diagram)(model, { look: options?.look, width }), said)
  const streamed = (s: string) =>
    Stream.runCollect(Diagram.prefixes(diagram)(Stream.make(s), { look: options?.look, width: 390 }))
  return runLaw("drawTotal", (fail) =>
    Effect.gen(function*() {
      for (const model of yield* samples(diagram, options)) {
        for (const width of [undefined, ...(options?.widths ?? [390, 1440])]) {
          const why = yield* draw(model, width)
          if (why) return fail({ model, width }, why)
        }
        const doc = encode(diagram, model)
        for (const input of Keys.isRec(doc) ? [...broken(diagram.catalog, doc), ...prefixes(doc)] : []) {
          const salvaged = yield* Effect.result(
            Effect.try({ try: () => Diagram.salvage(diagram)(input), catch: (e) => `salvage threw ${thrown(e)}` })
          )
          if (Result.isFailure(salvaged)) return fail({ input }, salvaged.failure)
          const why = unlisted(salvaged.success.problems) ?? (yield* draw(salvaged.success.model, 390))
          if (why) return fail({ input, salvaged: salvaged.success.model }, why)
        }
        const text = writeJson(doc)
        for (const q of [1, 2, 3]) {
          const input = text.slice(0, Math.round((text.length * q) / 4))
          const drawn = yield* streamed(input)
          const why = drawn.length === 0 ? "prefixes drew nothing" : drawn.map(said).find((w) => w !== undefined)
          if (why) return fail({ input }, why)
        }
      }
    }))
}

/**
 * At every width from 320 to 1440 px (every 80, and 390 and 768), the drawing fits or reports `scrolls`, its smallest
 * text is at least `minText`, and every part of the model is drawn (a mark's `part` or `parts` names it) or reported
 * `omitted` (no silent loss), but a part the model's own look hides (a rule on the whole part, in no state).
 */
export const fitSound = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<LawResult, never, Text.TextMetrics> => {
  const look = options?.look ?? Look.standard
  const widths = options?.widths ?? [390, 768, ...Array.from({ length: 15 }, (_, i) => 320 + 80 * i)]
  return runLaw("fitSound", (fail) =>
    Effect.gen(function*() {
      for (const model of yield* samples(diagram, options)) {
        // The model's own look may set the floor, as the pipeline merges it, and hide parts: those need no mark.
        const own = Keys.isRec(model) && Keys.isRec(model["look"]) ? model["look"] : undefined
        const merged = Looks.forType(Looks.merge(look, own), diagram.name)
        const floor = Math.max(11, merged.metrics.minText)
        const hides = merged.rules.filter((r) => r.set.hidden === true && !r.when.role)
        const roleHides = merged.rules.filter((r) => r.set.hidden === true && r.when.role !== undefined)
        const hidden = new Set(hides.flatMap((r) => Part.select(diagram)(model, r.when).map(Part.key)))
        const parts = Part.select(diagram)(model, {})
        for (const width of widths) {
          const { problems, scene } = yield* Diagram.draw(diagram)(model, { look, width })
          const at = { model, width }
          const shown = scene.width * scene.fit.scale
          if (shown > width + 0.5 && !problems.some((p) => p.code === "scrolls")) {
            return fail(at, `${shown.toFixed(1)} px wide in ${width} px, with no scrolls reported`)
          }
          const small = scene.fit.smallestText
          if (small > 0 && small < floor - 1e-9) return fail(at, `text at ${small} px, under ${floor}`)
          const drawn = new Set(scene.marks.flatMap((m) => [m.part, ...(m.parts ?? [])]))
          const lost = new Set(problems.flatMap((p) => (p.code === "omitted" ? [p.at] : [])))
          const isHiddenByRole = (p: Part.Ref, unhidden: Scene.Scene): boolean => {
            const k = Part.key(p)
            const roles = new Set(unhidden.marks.filter((m) => m.part === k || m.parts?.includes(k)).map((m) => m.role))
            return roles.size > 0 && roleHides.some((r) => {
              const { role, ...rest } = r.when
              return role !== undefined && roles.has(role) &&
                Part.select(diagram)(model, rest).some((x) => Part.key(x) === k)
            })
          }
          const missingList = parts.filter((p) => {
            const k = Part.key(p)
            return options?.drawn?.(p, model) !== false && !drawn.has(k) && !hidden.has(k) &&
              !lost.has(Keys.pointer([p.collection, p.id]))
          })
          let missing = missingList[0]
          if (missing !== undefined && roleHides.length > 0) {
            const base = { ...merged, rules: merged.rules.filter((r) => r.set.hidden !== true) }
            const stripped = Keys.isRec(model) ? (({ look: _l, ...rest }) => rest)(model) : model
            const cleanModel = Schema.is(diagram)(stripped) ? stripped : model
            const plain = (yield* Diagram.draw(diagram)(cleanModel, { look: base, width })).scene
            missing = missingList.find((p) => !isHiddenByRole(p, plain))
          }
          if (missing) return fail(at, `${Part.key(missing)} is neither drawn nor reported omitted`)
        }
      }
    }))
}

/**
 * Decode then encode is stable: a text the codec wrote reads back to a model that it writes as the same text.
 * @stability unstable
 */
export const roundTrip = <M>(
  codec: Schema.Codec<M, string>,
  models: Arbitrary.Arbitrary<M>,
  options?: LawOptions
): Effect.Effect<LawResult> =>
  runLaw("roundTrip", (fail) =>
    Effect.gen(function*() {
      const encodeText = Schema.encodeUnknownResult(codec)
      for (const model of yield* Arbitrary.sampleEffect(models, { count: options?.runs ?? 50, seed: 1, size: 8 })) {
        const text = encodeText(model)
        if (Result.isFailure(text)) return fail(model, `does not write: ${text.failure.message}`)
        const read = Schema.decodeResult(codec)(text.success)
        if (Result.isFailure(read)) return fail(text.success, `does not read back: ${read.failure.message}`)
        const again = encodeText(read.success)
        if (Result.isFailure(again) || again.success !== text.success) {
          return fail(
            text.success,
            `reads back to a model written as ${Result.isFailure(again) ? "nothing" : again.success}`
          )
        }
      }
    }))

/** Applying a diff then its inverse gives back the model, for pairs of models and for each part removed and renamed. */
export const patchInverse = <M, E>(diagram: Diagram.Diagram<M, E>, options?: LawOptions): Effect.Effect<LawResult> =>
  runLaw("patchInverse", (fail) =>
    Effect.gen(function*() {
      const models = yield* samples(diagram, options)
      const apply = Patch.apply(diagram)
      const same = (a: M, b: M) => Keys.same(encode(diagram, a), encode(diagram, b))
      const step = (from: M, patch: Patch.Patch, expect: M, what: string, at: unknown) => {
        const r = apply(from, patch)
        if (Result.isFailure(r)) return fail(at, `the ${what} does not apply: ${explain(r.failure)}`)
        return same(r.success, expect)
          ? undefined
          : fail(at, `applying the ${what} does not give ${what === "diff" ? "the other model" : "back the model"}`)
      }
      const pairs: Array<readonly [M, M]> = []
      for (const [i, before] of models.entries()) {
        const next = models[(i + 1) % models.length]
        if (next !== undefined) pairs.push([before, next])
        const parts = Part.select(diagram)(before, {})
        const part = parts[i % Math.max(1, parts.length)]
        const edits = part
          ? [Patch.remove(diagram)(before, part), Patch.rename(diagram)(before, part, `renamed${i}`)]
          : []
        for (const edit of edits) {
          const after = apply(before, edit)
          if (Result.isFailure(after)) {
            return fail({ before, edit }, `an edit's own patch does not apply: ${explain(after.failure)}`)
          }
          pairs.push([before, after.success])
        }
      }
      for (const [before, after] of pairs) {
        const patch = Patch.diff(diagram)(before, after)
        const at = { before, after, patch }
        const inverse = Patch.invert(diagram)(before, patch)
        if (Result.isFailure(inverse)) return fail(at, `the inverse failed: ${explain(inverse.failure)}`)
        const bad = step(before, patch, after, "diff", at) ??
          step(after, inverse.success, before, "inverse", { ...at, inverse: inverse.success })
        if (bad) return bad
      }
    }))

/** The codes that say a layout rule was not honoured. */
const REPORTS: ReadonlyArray<string> = ["unhonored", "unmet", "clash", "pin-against-flow"]

/** The model with these layout rules for its own. */
const ruled = (model: unknown, rules: ReadonlyArray<Layout.Rule>): unknown => {
  const doc = Keys.isRec(model) ? model : {}
  return { ...doc, layout: { ...(Keys.isRec(doc["layout"]) ? doc["layout"] : {}), rules } }
}

/**
 * Rules of each kind the law measures, one kind at a time, on the first two parts of the model's first node
 * collection (else its first) that sit in one frame: two pins, an alignment, a gap and a nudge.
 */
const probes = (cat: Part.Catalog, model: unknown): Array<ReadonlyArray<Layout.Rule>> => {
  const lead = cat.collections.find((c) => c.role === "node") ?? cat.collections[0]
  const up = cat.refs.find((r) => r.from === lead?.key && r.parent)
  const elements = Keys.elementsOf(model, lead?.key ?? "")
  const frameOf = (i: number) => (up ? Keys.valueAt(elements[i], up.at) : undefined)
  const ids = lead ? Keys.keysOf(elements, lead) : []
  const named = (id: string | undefined) => !!id && !id.startsWith("#")
  const j = ids.findIndex((id, i) => i > 0 && frameOf(i) === frameOf(0) && named(id))
  if (j < 0 || !named(ids[0])) return []
  // By key, as a rule names a part whose id another collection repeats.
  const [a, b] = [`${lead?.key}/${ids[0]}`, `${lead?.key}/${ids[j]}`]
  return [
    [{ _tag: "Pin", part: a, x: 0, y: 0 }, { _tag: "Pin", part: b, x: 240, y: 200 }],
    [{ _tag: "Align", targets: [a, b], axis: "y" }],
    [{ _tag: "Gap", from: a, to: b, axis: "x", min: 160 }],
    [{ _tag: "Nudge", targets: [a], dx: 2, dy: 1 }]
  ]
}

const sameBox = (a: Scene.Box, b: Scene.Box | undefined) =>
  b !== undefined &&
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.width - b.width), Math.abs(a.height - b.height)) < 1

/**
 * Why a drawing neither honours nor reports one of its rules, measured on the parts' boxes: pins in one frame keep the
 * distances they ask for, aligned parts share their centre, start or end, a gap holds between centres, and a nudge
 * moves its parts from where `before` drew them.
 */
const dishonest = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  rules: ReadonlyArray<Layout.Rule>,
  { problems, scene }: Diagram.Drawn,
  before: Scene.Scene | undefined
): string | undefined => {
  const said = (i: number) =>
    problems.some((p) =>
      REPORTS.includes(p.code) && (p.at === `/layout/rules/${i}` || p.at.startsWith(`/layout/rules/${i}/`))
    )
  // A rule names a part by its key, or by its id in the first collection that holds it.
  const keyOf = (name: string) => {
    const ref = name.includes("/") ? undefined : Part.select(diagram)(model, { ids: [name] })[0]
    return ref ? Part.key(ref) : name
  }
  // A part's box: its own marks (else those that show it among others), but the lines into it a type draws as its
  // own (an event model's arrows) when it has more.
  const marksOf = (name: string) => {
    const k = keyOf(name)
    const own = scene.marks.filter((m) => m.part === k)
    return own.length > 0 ? own : scene.marks.filter((m) => m.parts?.includes(k))
  }
  const boxOf = (name: string) => {
    const marks = marksOf(name)
    const body = marks.filter((m) => m.role !== "edge")
    return marks.length === 0 ? undefined : Scene.bounds(body.length > 0 ? body : marks)
  }
  // Where the layout put a part: its named point, which a shape's own bounds or an outside label do not move. A type
  // that names its parts' points places only those (a graph's nodes, not its lines); another, its parts' boxes.
  // Edge-only parts without a named point (e.g. a zero-node graph with self-loops) are never placed nodes.
  const pointed = Object.keys(scene.points).some((k) => scene.points[k] !== undefined && boxOf(k) !== undefined)
  const placed = (name: string) => {
    const k = keyOf(name)
    const ms = marksOf(name)
    const edgeOnly = ms.some((m) => m.role === "edge") &&
      ms.every((m) => m.role === "edge" || m.role === "label" || m.role === "note")
    if (scene.points[k] === undefined && (pointed || edgeOnly)) return undefined
    return boxOf(name)
  }
  const centre = (name: string, b: Scene.Box, axis: "x" | "y") =>
    scene.points[keyOf(name)]?.[axis] ?? (axis === "x" ? b.x + b.width / 2 : b.y + b.height / 2)
  const named = (t: Layout.Targets) => ("length" in t ? t : Part.select(diagram)(model, t).map(Part.key))
  // A pin places a part in its frame: the drawing, or the group its parent ref names.
  const parent = (name: string): unknown => {
    const at = Part.select(diagram)(model, { ids: [name.slice(name.indexOf("/") + 1)] })[0]
    const coll = diagram.catalog.collections.find((c) => c.key === at?.collection)
    const up = diagram.catalog.refs.find((r) => r.from === at?.collection && r.parent)
    if (!at || !coll || !up) return undefined
    const elements = Keys.elementsOf(model, coll.key)
    return Keys.valueAt(elements[Keys.keysOf(elements, coll).indexOf(at.id)], up.at)
  }
  const pins = new Map<
    unknown,
    Array<{ readonly i: number; readonly x: number | undefined; readonly y: number | undefined }>
  >()
  const pmarks = (s: Scene.Scene, k: string) =>
    s.marks.filter((m) => m.role !== "legend" && (m.part === k || m.parts?.includes(k))).map((m) =>
      [m.id, Scene.bounds([m])] as const
    )
  const checkNudge = (targets: Layout.Targets, rule: string, prev: Scene.Scene) => {
    for (const t of named(targets)) {
      const k = keyOf(t)
      const [was, now] = [new Map(pmarks(prev, k)), pmarks(scene, k)]
      if (now.some(([, a]) => a.width * a.height > 0) && now.every(([id, a]) => sameBox(a, was.get(id)))) {
        return `${rule}, leaves ${t} where it was, not reported`
      }
    }
    return undefined
  }
  const checkRule = (i: number, r: Layout.Rule): string | undefined => {
    const rule = `rule ${i}, ${r._tag}`
    if (r._tag === "Pin" && (r.form === undefined || r.form === scene.fit.form)) {
      const b = placed(r.part)
      if (!b) return undefined
      const p = parent(r.part)
      const delta = (a: "x" | "y") => (r[a] === undefined ? undefined : centre(r.part, b, a) - r[a])
      pins.set(p, [...(pins.get(p) ?? []), { i, x: delta("x"), y: delta("y") }])
    } else if (r._tag === "Align") {
      const [axis, size] = r.axis === "x" ? (["x", "width"] as const) : (["y", "height"] as const)
      const at = named(r.targets).flatMap((t) => {
        const b = placed(t)
        return !b ? [] : [!r.at || r.at === "center" ? centre(t, b, axis) : b[axis] + (r.at === "end" ? b[size] : 0)]
      })
      const spread = Math.max(...at) - Math.min(...at)
      if (at.length > 1 && spread > 1) return `${rule} on ${r.axis}, is ${spread.toFixed(1)} px out, not reported`
    } else if (r._tag === "Gap") {
      const [a, b] = [placed(r.from), placed(r.to)]
      const d = a && b ? Math.max(centre(r.to, b, r.axis) - centre(r.from, a, r.axis), b[r.axis] - a[r.axis]) : Infinity
      if (d < r.min - 1) return `${rule}, is ${d.toFixed(1)} px on ${r.axis}, under ${r.min}, not reported`
    } else if (r._tag === "Nudge" && before) return checkNudge(r.targets, rule, before)
    return undefined
  }
  for (const [i, r] of rules.entries()) {
    const why = said(i) ? undefined : checkRule(i, r)
    if (why) return why
  }
  for (const frame of pins.values()) {
    for (const axis of ["x", "y"] as const) {
      const set = frame.flatMap((f) => (f[axis] === undefined ? [] : [{ i: f.i, d: f[axis] }]))
      const first = set[0]
      const off = first && set.find((f) => Math.abs(f.d - first.d) > 1)
      if (off) return `rule ${off.i}, Pin, is ${(off.d - first.d).toFixed(1)} px off on ${axis}, not reported`
    }
  }
  return undefined
}

/**
 * Every layout rule in a model is honoured, or reported `unhonored`, `unmet`, `clash` or `pin-against-flow` at its pointer
 * (`/layout/rules/<i>`): each model's own rules, and rules of each kind the law gives two of its parts in the draw's
 * layout layer, one kind at a time, on the model without its own. Honoured is measured on the drawn parts' boxes for
 * `Pin`, `Align`, `Gap` and `Nudge` (its own nudge: how far a part moves is the type's, a pie pulling a slice out
 * along its bisector); the other kinds count as honoured unless reported.
 */
export const layoutHonest = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<LawResult, never, Text.TextMetrics> => {
  const draw = (model: M, rules?: ReadonlyArray<Layout.Rule>) =>
    Diagram.draw(diagram)(model, { look: options?.look, ...(rules && { layout: { rules } }) })
  return runLaw("layoutHonest", (fail) =>
    Effect.gen(function*() {
      for (const model of yield* samples(diagram, options)) {
        const own = Keys.valueAt(model, ["layout", "rules"])
        if (Array.isArray(own) && own.length > 0) {
          const why = dishonest(diagram, model, own, yield* draw(model), undefined)
          if (why) return fail({ model }, why)
        }
        // Without its own rules, through its Schema, so the law's are the only ones and keep their pointers.
        const bare = Result.getOrUndefined(Check.check(diagram, ruled(encode(diagram, model), [])))
        if (bare === undefined) continue
        const sets = probes(diagram.catalog, bare)
        const plain = sets.length === 0 ? undefined : (yield* draw(bare)).scene
        for (const rules of sets) {
          const why = dishonest(diagram, bare, rules, yield* draw(bare, rules), plain)
          if (why) return fail({ model: bare, layout: { rules } }, why)
        }
      }
    }))
}

/**
 * A drawing given its own scene as `DrawOptions.previous` is drawn the same, at every width: an edit that changes
 * nothing moves nothing, and the engines that start from the last scene start from a drawing they would make.
 */
export const nearStill = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  runLaw("nearStill", (fail) =>
    Effect.gen(function*() {
      for (const model of yield* samples(diagram, options)) {
        for (const width of [undefined, ...(options?.widths ?? [390, 1440])]) {
          const draw = (previous?: Scene.Scene) =>
            Diagram.draw(diagram)(model, { look: options?.look, width, previous })
          const { scene } = yield* draw()
          const again = (yield* draw(scene)).scene
          if (Keys.same(again, scene)) continue
          const moved = again.marks.find((m, i) => !Keys.same(m, scene.marks[i]))
          return fail({ model, width }, `drawn again from its own scene, ${moved?.id ?? "the scene"} changed`)
        }
      }
    }))

/**
 * The look passes `Look.audit`, and authors' colours keep it: every CSS colour name, tinted, is a wash on which the
 * look's text and text2 keep 4.5:1 and its border and edge 3:1, in each scheme, with no problem reported.
 */
export const contrast = (look: Look.Look): LawResult => {
  const found = Look.audit(look)
  if (found.length > 0) return failed("contrast", found, found.map((p) => p.message).join("; "))
  for (const css of Color.names()) {
    const { swatch, problems } = Look.tint(look, css)
    for (const [scheme, palette] of Palettes.schemesOf(look)) {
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

// ---------------------------------------------------------------------------------------------------------------
// Where a part is drawn (R-CHAR-39)
// ---------------------------------------------------------------------------------------------------------------

/** The marks a name picks: the mark of that id, else the marks that show that part. */
const marksOf = (scene: Scene.Scene, name: string): ReadonlyArray<Scene.Mark> => {
  const mark = Scene.find(scene, name)
  return mark ? [mark] : Scene.ofPart(scene, name)
}

/** Points along a mark's outline as drawn, its transform applied, at most a quarter pixel apart. */
const along = (mark: Scene.Mark): Array<Scene.Point> => {
  const o = Scene.outline(mark)
  const n = Math.min(4096, Math.max(8, Math.ceil(Scene.length(o) * 4)))
  const [a, b, c, d, e, f] = mark.transform ?? [1, 0, 0, 1, 0, 0]
  return Array.from({ length: n + 1 }, (_, i) => {
    const { x, y } = Scene.pointAt(o, { share: i / n }).point
    return { x: a * x + c * y + e, y: b * x + d * y + f }
  })
}

const nearest = (marks: ReadonlyArray<Scene.Mark>, p: Scene.Point): number =>
  marks.reduce((d, m) => Math.min(d, Scene.distance(m, p)), Infinity)

/** How deep a point lies in the closed marks: its distance to the rim of one it is inside, else 0. */
const depth = (marks: ReadonlyArray<Scene.Mark>) => {
  const rims = marks.filter((m) => Scene.outline(m).closed).map((m) => {
    const p = Scene.outline(m).points
    const points = [...p, ...p.slice(-2), ...p.slice(0, 2), ...p.slice(0, 2)]
    return [m, { ...m, _tag: "Path", outline: { points, closed: false } }] as const
  })
  return (p: Scene.Point) =>
    rims.reduce((d, [m, rim]) => (Scene.distance(m, p) > 0 ? d : Math.max(d, Scene.distance(rim, p))), 0)
}

const most = (marks: ReadonlyArray<Scene.Mark>, f: (p: Scene.Point) => number): number =>
  marks.flatMap(along).reduce((d, p) => Math.max(d, f(p)), 0)

const least = (from: ReadonlyArray<Scene.Mark>, to: ReadonlyArray<Scene.Mark>): number =>
  from.flatMap(along).reduce((d, p) => Math.min(d, nearest(to, p)), Infinity)

/**
 * Checks where a part is drawn, on the scene that is shown rather than in the model (R-CHAR-39): `part` (a mark id
 * or part key) in `scene`, or in `timeline.at(t)` for a time, against a target within `tolerance` px (default 0.5).
 * `near`: its outline reaches a point or another part; `inside`: it lies within a box or another part; `apart`: it
 * overlaps none of the parts named. A miss reports the distance in `message`. Plain.
 *
 * Outlines are measured as drawn (`Scene.distance`), at points a quarter pixel apart; a line has no inside, so it
 * overlaps a shape it runs into, never another line.
 */
export const geometry = (
  scene: Scene.Scene,
  part: string,
  expect:
    | { readonly near: Scene.Point | string }
    | { readonly inside: Scene.Box | string }
    | { readonly apart: ReadonlyArray<string> },
  tolerance = 0.5
): LawResult => {
  const ok: LawResult = { law: "geometry", ok: true }
  const own = marksOf(scene, part)
  const targets = "apart" in expect ? expect.apart : "near" in expect ? [expect.near] : [expect.inside]
  const missing = [part, ...targets].find((t) => typeof t === "string" && marksOf(scene, t).length === 0)
  if (missing !== undefined) return failed("geometry", { part, ...expect }, `${String(missing)} is not drawn`)
  const name = (t: Scene.Point | Scene.Box | string) =>
    typeof t === "string" ? t : "width" in t ? `${t.x}, ${t.y}, ${t.width} x ${t.height}` : `${t.x}, ${t.y}`
  const check = (d: number, miss: (d: number) => string): LawResult =>
    d <= tolerance ? ok : failed("geometry", { part, ...expect }, `${part} ${miss(Math.round(d * 10) / 10)}`)
  if ("near" in expect) {
    const to = expect.near
    const theirs = typeof to === "string" ? marksOf(scene, to) : []
    const d = typeof to === "string" ? Math.min(least(own, theirs), least(theirs, own)) : nearest(own, to)
    return check(d, (d) => `is ${d} px from ${name(to)}`)
  }
  if ("inside" in expect) {
    const box = expect.inside
    const within = typeof box === "string"
      ? marksOf(scene, box)
      : [{ _tag: "Rect", id: "", role: "note", ...box } as const]
    return check(most(own, (p) => nearest(within, p)), (d) => `reaches ${d} px outside ${name(box)}`)
  }
  for (const other of expect.apart) {
    const theirs = marksOf(scene, other)
    const d = Math.max(most(own, depth(theirs)), most(theirs, depth(own)))
    if (d > tolerance) return check(d, (d) => `overlaps ${other} by ${d} px`)
  }
  return ok
}

/** `TestMotion`: a motion played on the TestClock, frame by frame, and the scene on screen (testing/motion.ts). */
export * as TestMotion from "./motion.ts"

// ---------------------------------------------------------------------------------------------------------------
// Random edits (the test kits, U-recommended)
// ---------------------------------------------------------------------------------------------------------------

/** A random edit: a patch, and the model it leaves. */
export interface Edit<M> {
  readonly patch: Patch.Patch
  readonly model: M
}

const Choice = /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isBetween({ minimum: 0, maximum: 255 }))
/** One edit's choices, each counted round the places there are (today's TestStates). */
const Choices = /*#__PURE__*/ Schema.Struct({ kind: Choice, part: Choice, given: Choice, to: Choice })

const rec = (u: unknown): Keys.Rec => (Keys.isRec(u) ? u : {})

/** `id` if no part holds it, else `id_2`, `id_3` and on; ids keep only the characters `Part.Id` allows. */
const unused = (taken: ReadonlySet<string>, id: string): string => {
  const base = id.replace(/[^\p{L}\p{N}_.-]/gu, "_").replace(/^-/, "_")
  let out = base
  for (let n = 2; taken.has(out); n++) out = `${base}_${n}`
  return out
}

/**
 * One edit its choices pick, as a patch that applies and checks, else none: a part of `donor` added under an id of
 * its own, a part removed with what depends on it, moved in its list, renamed with every reference to it, given the
 * fields of a donor's part of its collection, or a field of the model's own set as the donor has it. A pick that
 * fails tries the next part and the next donor's part, eight times.
 */
const edit = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, donor: Keys.Rec, c: typeof Choices.Type) => {
  const colls = diagram.collections
  const doc = rec(encode(diagram, model))
  const parts = colls.flatMap((coll) =>
    Keys.keysOf(Keys.elementsOf(doc, coll.key), coll).map((id, i) => ({ coll, id, i }))
  )
  const taken = new Set(parts.map((p) => p.id))
  const fields = Object.keys({ ...doc, ...donor }).filter((k) => !colls.some((coll) => coll.key === k))
  const after = (next: Keys.Rec): Patch.Patch | undefined => {
    const r = Check.check(diagram, connect(diagram, next))
    return Result.isSuccess(r) ? Patch.diff(diagram)(model, r.success) : undefined
  }
  const put = (key: string, change: (list: Array<unknown>) => unknown) => {
    const list = [...Keys.elementsOf(doc, key)]
    change(list)
    return after({ ...doc, [key]: list })
  }
  const named = (e: Keys.Rec, coll: Keys.Coll, id: unknown) => (typeof id === "string" ? { ...e, [coll.id]: id } : e)
  const kind = c.kind % 6
  for (let attempt = 0; attempt < 8; attempt++) {
    const p = parts[(c.part + attempt) % parts.length]
    const ref = p && { collection: p.coll.key, id: p.id }
    // A change takes a donor's part of the part's own collection; an add takes any.
    const given = colls.flatMap((coll) =>
      kind === 4 && coll !== p?.coll ? [] : Keys.elementsOf(donor, coll.key).map((e) => ({ coll, e: rec(e) }))
    )
    const g = given[(c.given + attempt) % given.length]
    const field = fields[(c.part + attempt) % fields.length]
    const patch = kind === 0
      ? g && put(g.coll.key, (l) => {
        const id = g.e[g.coll.id]
        l.splice(c.to % (l.length + 1), 0, named(g.e, g.coll, typeof id === "string" ? unused(taken, id) : id))
      })
      : kind === 1
      ? ref && Patch.remove(diagram)(model, ref)
      : kind === 2
      ? p && put(p.coll.key, (l) => l.splice(c.to % l.length, 0, ...l.splice(p.i, 1)))
      : kind === 3
      ? ref && Patch.rename(diagram)(model, ref, unused(taken, `${ref.id}_${c.to}`))
      : kind === 4
      ? p && g && put(p.coll.key, (l) => (l[p.i] = named(g.e, p.coll, rec(l[p.i])[p.coll.id])))
      : field &&
        after(Object.fromEntries(Object.entries({ ...doc, [field]: donor[field] }).filter(([, v]) => v !== undefined)))
    if (!patch || patch.length === 0) continue
    const r = Patch.apply(diagram)(model, patch)
    if (Result.isSuccess(r)) return { patch, model: r.success }
  }
  return undefined
}

/**
 * Random edits of a model, for property tests of an app's own edit handling (today's TestStates): at most `count`
 * (default 8), each a patch that `Patch.apply` applies to the model the edits before it leave and that checks
 * there, given with that model. What an edit adds or sets comes from a model `arbitrary` draws, so it is the
 * Schema's own, its references connected by the checker's fixes; an edit no part allows is left out. A failing
 * property shrinks to fewer edits, each nearer the first kind (an add) and the first part.
 * @stability unstable
 */
export const edits = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options?: { readonly count?: number | undefined }
): Arbitrary.Arbitrary<ReadonlyArray<Edit<M>>> =>
  Arbitrary.all([arbitrary(diagram), Arbitrary.array(Arbitrary.schema(Choices), { maxLength: options?.count ?? 8 })])
    .pipe(Arbitrary.map(([donor, choices]) => {
      const out: Array<Edit<M>> = []
      for (const c of choices) {
        const next = edit(diagram, out.at(-1)?.model ?? model, rec(encode(diagram, donor)), c)
        if (next) out.push(next)
      }
      return out
    }))

// ---------------------------------------------------------------------------------------------------------------
// Scene snapshots (the test kits, U-recommended)
// ---------------------------------------------------------------------------------------------------------------

/**
 * A scene as stable text for snapshot tests, in place of raw SVG: its type and drawn size, the colour tokens it
 * paints with (light, then dark; the canvas always), then a line per mark in drawing order, led by its id: its kind,
 * its geometry to a tenth of a pixel (half pixels, common in layouts, sit clear of the rounding's edges), its words
 * with their widths and font, and its paint, each as `Svg.write` draws it (an unset fill as its default, a stroke's
 * width only with a stroke, a corner no rounder than the box allows), its clip, effects, blend and group. Each
 * gradient, pattern and effect a mark or a group names is a `def` line after the colours, by its fields, and the
 * camera and each group (its map, opacity, clip, effects and blend) a line before the marks. What no one sees (parts, keys, rows, roles,
 * classes, layers, labels for screen readers, arrowhead names, the title and description, the rest of the fit
 * report, the look's name, the engine) is left out, so a drawing that shows the same gives the same text; ids stay,
 * as the lines' names. Plain.
 * @stability unstable
 */
export const snapshot = (scene: Scene.Scene): string => {
  const at = (ns: ReadonlyArray<number>, k = 10) => ns.map((n) => `${Math.round(n * k) / k}`).join(" ")
  const quote = (t: string) => `"${t.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n")}"`
  const token = (t: string | undefined): t is string => t !== undefined && Object.hasOwn(scene.palette, t)
  const used = new Set(token("canvas") ? ["canvas"] : [])
  const shape = (m: Scene.Mark): ReadonlyArray<unknown> => {
    if (m._tag === "Rect") {
      const r = Math.min(m.radius ?? 0, m.width / 2, m.height / 2)
      return [at([m.x, m.y, m.width, m.height]), r > 0 && `r${at([r])}`]
    }
    if (m._tag === "Ellipse") return [at([m.cx, m.cy, m.rx, m.ry])]
    if (m._tag === "Path") return [at(m.outline.points), m.outline.closed && "z"]
    if (m._tag === "Icon") return [at([m.x, m.y, m.size]), m.name]
    if (m._tag === "Image") {
      const r = Math.min(m.radius ?? 0, m.width / 2, m.height / 2)
      const href = m.href.length > 64 ? `${m.href.slice(0, 48)}…${m.href.length}` : m.href
      return [
        at([m.x, m.y, m.width, m.height]),
        r > 0 && `r${at([r])}`,
        m.fit ?? "cover",
        m.focus && `focus=${at(m.focus, 100)}`,
        quote(href)
      ]
    }
    const f = m.font
    const font = `font=${at([f.size])}/${f.weight ?? 400}${f.style === "italic" ? "/italic" : ""}`
    const leading = m.lines.length > 1 && `leading=${at([(f.lineHeight ?? 1.25) * f.size])}`
    const widths = m.widths.some((w) => w > 0) && `widths=${at(m.widths.map((w) => Math.max(0, w)))}`
    return [at([m.x, m.y]), m.anchor, quote(m.lines.join("\n")), widths, font, leading, quote(f.family)]
  }
  // The gradients, patterns and effects the marks and groups name, each written once as a `def` line.
  const [fillDefs, effectDefs] = [scene.defs?.fills ?? {}, scene.defs?.effects ?? {}]
  const [fills, effects] = [new Set<string>(), new Set<string>()]
  const clipOf = (c: Scene.ClipShape): string =>
    c._tag === "Rect"
      ? `clip=rect ${at([c.x, c.y, c.width, c.height])}${(c.radius ?? 0) > 0 ? ` r${at([c.radius ?? 0])}` : ""}`
      : c._tag === "Ellipse"
      ? `clip=ellipse ${at([c.cx, c.cy, c.rx, c.ry])}`
      : `clip=outline ${at(c.outline.points)}${c.outline.closed ? " z" : ""}`
  /** A mark's or a group's clip, effects and blend. */
  const styled = (
    clip: Scene.ClipShape | undefined,
    effect: string | ReadonlyArray<string> | undefined,
    blend: Scene.BlendMode | undefined
  ) => {
    const named = effect === undefined ? [] : typeof effect === "string" ? [effect] : effect
    for (const e of named) if (Object.hasOwn(effectDefs, e)) effects.add(e)
    return [
      clip !== undefined && clipOf(clip),
      named.length > 0 && `effect=${named.join(",")}`,
      blend !== undefined && blend !== "normal" && `blend=${blend}`
    ]
  }
  /** Notes the colours and the gradient or pattern a mark paints with: a gradient's or a pattern's name shadows a token's. */
  const note = (fill: string | undefined, stroke: string | undefined) => {
    if (fill !== undefined && Object.hasOwn(fillDefs, fill)) fills.add(fill)
    else if (token(fill)) used.add(fill)
    if (token(stroke)) used.add(stroke)
  }
  const line = (m: Scene.Mark): string => {
    const p = m.paint ?? {}
    const ink = m._tag === "Text" ? "text" : m._tag === "Icon" ? "text2" : "none"
    const fill = p.fill ?? (ink === "none" || token(ink) ? ink : undefined)
    const stroke = p.stroke === "none" ? undefined : p.stroke
    note(fill, stroke)
    return [
      m.id,
      m._tag,
      ...shape(m),
      fill !== undefined && `fill=${fill}`,
      stroke !== undefined && `stroke=${stroke} strokeWidth=${at([p.strokeWidth ?? 1], 100)}`,
      p.dash?.length && `dash=${at(p.dash, 100)}`,
      p.opacity !== undefined && p.opacity !== 1 && `opacity=${at([p.opacity], 100)}`,
      m.transform && `transform=${at(m.transform, 100)}`,
      ...styled(m.clip, p.effect, p.blend),
      m.group !== undefined && `group=${m.group}`,
      m.link !== undefined && `link=${m.link}`
    ].filter((w) => typeof w === "string").join(" ")
  }
  const marks = scene.marks.map(line)
  const groups = (scene.groups ?? []).map((g) =>
    [
      "group",
      g.id,
      g.parent !== undefined && `parent=${g.parent}`,
      g.space === "viewport" && "space=viewport",
      g.parallax !== undefined && `parallax=${at([g.parallax], 100)}`,
      g.pose !== undefined && `pose=${valueOf(g.pose)}`,
      g.transform && `transform=${at(g.transform, 100)}`,
      g.opacity !== undefined && g.opacity !== 1 && `opacity=${at([g.opacity], 100)}`,
      ...styled(g.clip, g.effect, g.blend)
    ].filter((w) => typeof w === "string").join(" ")
  )
  const camera = scene.camera === undefined ? [] : [`camera ${at(scene.camera, 100)}`]
  if (Object.hasOwn(fillDefs, "canvas")) fills.add("canvas")
  const defLine = (kind: "fill" | "effect", name: string, def: Scene.FillDef | Scene.EffectDef) => {
    // Its colours are the palette's when they are tokens: a stop's, a tile's, its ground's, a shadow's.
    const colours = (v: unknown): void => {
      if (typeof v !== "object" || v === null) return
      for (const [k, w] of Object.entries(v)) {
        if ((k === "color" || k === "background") && typeof w === "string" && token(w)) used.add(w)
        else colours(w)
      }
    }
    colours(def)
    return `def ${kind} ${name} ${def._tag} ${fieldsOf(def)}`.trimEnd()
  }
  const defs = [
    ...[...fills].sort().flatMap((n) => (fillDefs[n] === undefined ? [] : [defLine("fill", n, fillDefs[n])])),
    ...[...effects].sort().flatMap((n) => (effectDefs[n] === undefined ? [] : [defLine("effect", n, effectDefs[n])]))
  ]
  const palette = [...used].sort().map((t) => [t, scene.palette[t]?.light, scene.palette[t]?.dark].join(" ").trim())
  const scale = scene.fit.scale === 1 ? "" : ` scale ${at([scene.fit.scale], 100)}`
  return [
    `${scene.type} ${at([scene.width])}x${at([scene.height])}${scale}`,
    ...palette,
    ...defs,
    ...camera,
    ...groups,
    ...marks
  ].join("\n")
}

/** A def's or a pose's fields, by name, as `name=value`: numbers to a hundredth, lists by commas, records in (). */
const fieldsOf = (o: object): string =>
  Object.keys(o).sort().flatMap((k) => {
    const v: unknown = Reflect.get(o, k)
    return k === "_tag" || v === undefined ? [] : [`${k}=${valueOf(v)}`]
  }).join(" ")
const valueOf = (v: unknown): string =>
  typeof v === "number"
    ? `${Math.round(v * 100) / 100}`
    : typeof v === "string"
    ? /[\s"\\(),=]/.test(v) ? `"${v.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"` : v
    : Array.isArray(v)
    ? v.map(valueOf).join(",")
    : typeof v === "object" && v !== null
    ? `(${fieldsOf(v)})`
    : `${v}`

/**
 * Every law for a type, with the line form as its round trip and `contrast` on its look; `corpus` runs apart, on
 * the type's Mermaid examples.
 */
export const laws = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<ReadonlyArray<LawResult>, never, Text.TextMetrics> =>
  Effect.all([
    // First, before `drawTotal` parses each sample's JSON: once V8 13.6 (Node 24) has parsed an object with a key
    // that is one backslash, its JSON.parse can read an escaped one-character key in the same place (the escape of
    // NUL) as that backslash, and the line form reads its values with JSON.parse (docs/archive/NOTES.md, the five exports).
    roundTrip(Data.codec(diagram, "lines"), arbitrary(diagram), options),
    drawTotal(diagram, options),
    fitSound(diagram, options),
    patchInverse(diagram, options),
    Effect.sync(() => contrast(options?.look ?? Look.standard)),
    layoutHonest(diagram, options),
    nearStill(diagram, options)
  ], { concurrency: 1 })

// ---------------------------------------------------------------------------------------------------------------
// The corpus law (step 6)
// ---------------------------------------------------------------------------------------------------------------

/** A read's problems, whether it read or not. */
const raised = (r: ReturnType<ReturnType<typeof Mermaid.read>>): ReadonlyArray<Problem.Problem> =>
  Result.isSuccess(r) ? r.success.problems : r.failure.reason._tag === "TooLarge" ? [] : r.failure.reason.problems

/**
 * Reads each example through `Mermaid.read([codec])`, so a codec whose `keyword` is not Mermaid's fails, then
 * writes it, reads it back, and draws what it read. Every problem on the way has a built-in code or one of the type's
 * `codes`, at its row's severity (exempting only `unsupported` at `error` from a write refusal and `omitted` at `error`
 * from a drawing that threw).
 */
export const corpus = <M>(
  codec: Mermaid.Codec<M>,
  examples: ReadonlyArray<{ readonly name: string; readonly text: string }>
): Effect.Effect<LawResult & { readonly held: number; readonly total: number }> =>
  Effect.gen(function*() {
    const [read, isModel, unlisted] = [Mermaid.read([codec]), Schema.is(codec.diagram), undeclared(codec.diagram)]
    const readOne = (raw: string, back: boolean): { readonly model: M } | string => {
      const [r, tail, verb] = [read(raw), back ? `\n${raw}` : "", back ? "read back" : "read"]
      const bad = unlisted(raised(r))
      if (bad) return `${back ? "reads back" : "reads"} ${bad}${tail}`
      if (Result.isFailure(r)) return `does not ${verb}: ${explain(r.failure)}${tail}`
      return isModel(r.success.model) ? { model: r.success.model } : "reads to a model its type refuses"
    }
    const round = (text: string): { readonly model: M } | string => {
      const first = readOne(text, false)
      if (typeof first === "string") return first
      const written = Mermaid.write(codec)(first.model)
      const writing = unlisted(written.problems, true)
      const error = written.problems.find(Problem.isError)
      if (writing) return `writes ${writing}`
      if (error) return `does not write: ${error.message}`
      const again = readOne(written.text, true)
      if (typeof again === "string") return again
      return Keys.same(encode(codec.diagram, again.model), encode(codec.diagram, first.model))
        ? first
        : `reads back as another model:\n${written.text}`
    }
    let held = 0
    let failure: LawResult | undefined
    for (const example of examples) {
      const r = round(example.text)
      const why = typeof r === "string"
        ? r
        : yield* Effect.map(Diagram.draw(codec.diagram)(r.model), ({ problems, scene }) => {
          const broke = problems.find(threw)
          const drawing = unlisted(problems)
          return broke
            ? `draws with a throw: ${broke.message}`
            : drawing
            ? `draws ${drawing}`
            : Number.isFinite(scene.width)
            ? undefined
            : "draws no scene with a finite size"
        })
      if (why) failure ??= failed("corpus", example, why)
      else held++
    }
    return { ...(failure ?? { law: "corpus", ok: true }), held, total: examples.length }
  }).pipe(Effect.provideService(Text.TextMetrics, fixed(8)))

// ---------------------------------------------------------------------------------------------------------------
// The feel laws (step 10)
// ---------------------------------------------------------------------------------------------------------------

/**
 * The feel laws of a type's drags (U-drag-algebra), by a drag fuzzer with no browser: random parts of random models,
 * pointer paths in steps of at most 2 px, pauses, and renders landing nearest first, in random orders and slower
 * than the pointer. One result per law: `reach`, `still`, `small`, `follow`, `blend`, `order` and `escape`.
 */
export const dragFeel = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions & { readonly drag?: Drag.Override<M> | undefined }
): Effect.Effect<ReadonlyArray<LawResult>, never, Text.TextMetrics> =>
  Effect.flatMap(
    samples(diagram, { ...options, runs: options?.runs ?? 12 }),
    (models) => Feel.feel(diagram, models, { runs: Math.max(24, models.length), drag: options?.drag })
  ).pipe(Effect.catch((e) => Effect.succeed([failed("dragFeel", undefined, thrown(e))])))
