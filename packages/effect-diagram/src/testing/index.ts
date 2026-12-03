/**
 * `effect-diagram/testing`: deterministic measuring, random valid models from the catalog, and laws every type
 * must pass. Every built-in type runs the laws in CI over generated models and over its examples; the docs app's
 * examples are tests too.
 *
 * Laws:
 * - `drawTotal`: drawing never throws, for any valid model and for salvaged and prefix-streamed input.
 * - `roundTrip`: decode then encode is stable for every codec (Mermaid, line form, data formats).
 * - `patchInverse`: applying a diff then its inverse gives back the model.
 * - `fitSound`: at every width from 320 to 1440 px the drawing fits or reports `scrolls`, keeps its text at the
 *   floor, and draws every part or reports it `omitted`, but a part the model's own look hides.
 * - `corpus`: every one of the 522 Mermaid corpus examples of a type reads, writes and reads back equal, and
 *   draws. Fidelity per type is a budget (j1: the four designs hold 30-42 of 55 hard-type examples).
 * - `dragFeel`: the feel laws of the type's drags (U-drag-algebra), by a drag fuzzer with no browser.
 *
 * `TestSession` drives the headless `Board` as a hand drives a view, with time on the TestClock; `TestAgent` is the
 * agent verbs in memory, connected to a TestSession's board.
 *
 * Step 2 builds the first three, `arbitrary` and the fixed measure, step 6 `corpus` and the line form's round
 * trip in `laws`, and step 5 `fitSound`, with every law drawing through `Diagram.draw`; `layoutHonest` comes with
 * the step that builds what it checks.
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
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Data from "../Data.ts"
import * as Diagram from "../Diagram.ts"
import type * as Drag from "../Drag.ts"
import * as Check from "../internal/check.ts"
import * as Color from "../internal/color.ts"
import * as Keys from "../internal/keys.ts"
import * as Looks from "../internal/look.ts"
import * as PlainPatch from "../internal/patch.ts"
import * as Look from "../Look.ts"
import * as Mermaid from "../Mermaid.ts"
import * as Part from "../Part.ts"
import * as Patch from "../Patch.ts"
import * as Problem from "../Problem.ts"
import * as Scene from "../Scene.ts"
import * as Text from "../Text.ts"
import * as Feel from "./drag.ts"

/** The headless `Board` driven with no Effect UI, on the TestClock: presses, drags, keys, resizes and frames. */
export * as TestSession from "./session.ts"

/**
 * The agent verbs in memory (RpcTest), reading and proposing to a TestSession's board as `agent:<name>`.
 * @stability unstable
 */
export * as TestAgent from "./agent.ts"

const fixedMeasure = (advance: number): Text.Measure => (run) => {
  const em = (advance * run.font.size) / 16
  const width = (line: string) => [...line].length * em
  const lines: Array<string> = []
  for (const paragraph of run.text.split("\n")) {
    let line = ""
    for (const word of paragraph.split(" ")) {
      const next = line === "" ? word : `${line} ${word}`
      if (line !== "" && run.maxWidth !== undefined && width(next) > run.maxWidth) {
        ;[lines[lines.length], line] = [line, word]
      } else line = next
    }
    lines.push(line)
  }
  const max = Math.max(1, run.maxLines ?? lines.length)
  const kept = lines.length > max ? [...lines.slice(0, max - 1), `${lines[max - 1]}…`] : lines
  const widths = kept.map(width)
  return {
    width: Math.max(0, ...widths),
    height: kept.length * run.font.size * (run.font.lineHeight ?? 1.2),
    ascent: run.font.size * 0.9,
    lines: kept,
    widths,
    truncated: kept !== lines
  }
}

/** A fixed advance per character (8 px at 16 px by default): deterministic layouts for snapshots. */
export const fixedText = (advance = 8): Layer.Layer<Text.TextMetrics> => Layer.succeed(Text.TextMetrics, fixed(advance))
const fixed = (advance: number) => Text.TextMetrics.of({ prepare: () => Effect.succeed(fixedMeasure(advance)) })

const encode = <M, E>(diagram: Diagram.Diagram<M, E>, model: M): unknown => {
  const r = Schema.encodeUnknownResult(diagram)(model)
  return Result.isSuccess(r) ? r.success : model
}

/** Applies the first error's fix until none is left: a reference retargets to the nearest id, a duplicate is renamed. */
const connect = <M, E>(diagram: Diagram.Diagram<M, E>, doc: unknown): unknown => {
  const colls = Keys.collsOf(diagram.catalog)
  for (let round = 0; round < 100; round++) {
    const fix = Check.problems(diagram, doc).problems.find((p) => Problem.isError(p) && p.fix !== undefined)?.fix
    const next = fix === undefined ? undefined : PlainPatch.apply(colls, doc, fix)
    if (next === undefined || !("doc" in next)) break
    doc = next.doc
  }
  return doc
}

/**
 * Random valid models of a type, with references that resolve, from the catalog: the Schema draws a model, the
 * checker's own fixes connect its references, and only models that check stay.
 * @stability unstable
 */
export const arbitrary = <M, E>(diagram: Diagram.Diagram<M, E>): Arbitrary.Arbitrary<M> =>
  Arbitrary.schema(diagram).pipe(
    Arbitrary.filterMap((model) => Check.check(diagram, connect(diagram, encode(diagram, model))))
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

/** One law's result: the first counterexample, if any. */
export interface LawResult {
  readonly law: string
  readonly ok: boolean
  readonly counterexample?: unknown
  readonly message?: string | undefined
}

const failed = (law: string, counterexample: unknown, message: string): LawResult => ({
  law,
  ok: false,
  counterexample,
  message
})

/**
 * The guide example and generated models, each with any look of its own: `Look.override`'s ranges keep a generated
 * look one a real page could write, and the pipeline merges it as it merges any model's look.
 */
const samples = <M, E>(diagram: Diagram.Diagram<M, E>, options: LawOptions | undefined) => {
  if (options?.models !== undefined) return Effect.succeed(options.models.map((m) => Diagram.salvage(diagram)(m).model))
  const example = diagram.guide.example
  const first = Schema.is(diagram)(example) ? [example] : []
  return Arbitrary.sampleEffect(arbitrary(diagram), { count: options?.runs ?? 50, seed: 1, size: 8 }).pipe(
    Effect.map((models) => [...first, ...models])
  )
}

/** A failure's problems in one line. */
const explain = (e: Problem.DiagramError): string =>
  e.reason._tag === "TooLarge"
    ? `${e.reason.actual} ${e.reason.limit}, past ${e.reason.max}`
    : e.reason.problems.map((p) => `${p.code} at ${p.at === "" ? "/" : p.at}: ${p.message}`).join("; ")

const thrown = (e: unknown): string => (e instanceof Error ? `${e.name}: ${e.message}` : String(e))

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
    const elements = doc[c.key]
    if (!Array.isArray(elements) || elements.length === 0) return []
    const nowhere = elements.map((e) =>
      Keys.isRec(e)
        ? Object.fromEntries(Object.entries(e).map(([k, v]) => [k, typeof v === "string" ? "nowhere" : v]))
        : e
    )
    return [{ ...doc, [c.key]: [...elements, elements[0]] }, { ...doc, [c.key]: [42, ...elements.slice(1)] }, {
      ...doc,
      [c.key]: nowhere
    }]
  })
]

/** Salvage, with a throw as its text: salvage must never throw either. */
const salvageOf = <M, E>(diagram: Diagram.Diagram<M, E>, input: unknown): { readonly model: M } | string => {
  try {
    return { model: Diagram.salvage(diagram)(input).model }
  } catch (e) {
    return `salvage threw ${thrown(e)}`
  }
}

/** What a door reports for a drawing that threw. */
const threw = (p: Problem.Problem): boolean => p.code === "omitted" && p.severity === "error"

/** Drawing never throws and always returns a scene, for valid, salvaged and prefix-streamed models at every width. */
export const drawTotal = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const models = yield* samples(diagram, options)
    const draw = (model: M, width: number | undefined) =>
      Effect.map(Diagram.draw(diagram)(model, { look: options?.look, width }), ({ problems, scene }) => {
        const finite = Number.isFinite(scene.width) && Number.isFinite(scene.height)
        return problems.find(threw)?.message ?? (finite ? undefined : "no scene with a finite size")
      })
    for (const model of models) {
      for (const width of [undefined, ...(options?.widths ?? [390, 1440])]) {
        const why = yield* draw(model, width)
        if (why !== undefined) return failed("drawTotal", { model, width }, why)
      }
      const doc = encode(diagram, model)
      for (const input of Keys.isRec(doc) ? [...broken(diagram.catalog, doc), ...prefixes(doc)] : []) {
        const salvaged = salvageOf(diagram, input)
        if (typeof salvaged === "string") return failed("drawTotal", { input }, salvaged)
        const why = yield* draw(salvaged.model, 390)
        if (why !== undefined) return failed("drawTotal", { input, salvaged: salvaged.model }, why)
      }
    }
    return { law: "drawTotal", ok: true }
  }).pipe(Effect.catch((e) => Effect.succeed(failed("drawTotal", undefined, thrown(e)))))

/**
 * At every width from 320 to 1440 px (every 80, and 390 and 768), the drawing fits or reports `scrolls`, its smallest
 * text is at least `minText`, and every part of the model is drawn (a mark's `part` or `parts` names it) or reported
 * `omitted` (no silent loss), but a part the model's own look hides (a rule on the whole part, in no state).
 */
export const fitSound = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const look = options?.look ?? Look.standard
    for (const model of yield* samples(diagram, options)) {
      // The model's own look may set the floor, as the pipeline merges it, and hide parts: those need no mark.
      const own = Keys.isRec(model) && Keys.isRec(model["look"]) ? model["look"] : undefined
      const merged = Looks.forType(Looks.merge(look, own), diagram.name)
      const floor = Math.max(11, merged.metrics.minText)
      const whole = (w: Part.Select) => w.role === undefined && w.state === undefined
      const hides = merged.rules.filter((r) => r.set.hidden === true && whole(r.when))
      const hidden = new Set(hides.flatMap((r) => Part.select(diagram)(model, r.when).map(Part.key)))
      for (const width of options?.widths ?? [390, 768, ...Array.from({ length: 15 }, (_, i) => 320 + 80 * i)]) {
        const { problems, scene } = yield* Diagram.draw(diagram)(model, { look, width })
        const at = { model, width }
        const shown = scene.width * scene.fit.scale
        if (shown > width + 0.5 && !problems.some((p) => p.code === "scrolls")) {
          return failed("fitSound", at, `${shown.toFixed(1)} px wide in ${width} px, with no scrolls reported`)
        }
        const small = scene.fit.smallestText
        if (small > 0 && small < floor - 1e-9) return failed("fitSound", at, `text at ${small} px, under ${floor}`)
        const drawn = new Set(scene.marks.flatMap((m) => [m.part, ...(m.parts ?? [])]))
        const lost = new Set(problems.flatMap((p) => (p.code === "omitted" ? [p.at] : [])))
        const missing = Part.select(diagram)(model, {}).find((part) =>
          options?.drawn?.(part, model) !== false && !drawn.has(Part.key(part)) && !hidden.has(Part.key(part)) &&
          !lost.has(Keys.pointer([part.collection, part.id]))
        )
        if (missing !== undefined) {
          return failed("fitSound", at, `${Part.key(missing)} is neither drawn nor reported omitted`)
        }
      }
    }
    return { law: "fitSound", ok: true }
  }).pipe(Effect.catch((e) => Effect.succeed(failed("fitSound", undefined, thrown(e)))))

/**
 * Decode then encode is stable: a text the codec wrote reads back to a model that it writes as the same text.
 * @stability unstable
 */
export const roundTrip = <M>(
  codec: Schema.Codec<M, string>,
  models: Arbitrary.Arbitrary<M>,
  options?: LawOptions
): Effect.Effect<LawResult> =>
  Effect.gen(function*() {
    const encodeText = Schema.encodeUnknownResult(codec)
    for (const model of yield* Arbitrary.sampleEffect(models, { count: options?.runs ?? 50, seed: 1, size: 8 })) {
      const text = encodeText(model)
      if (Result.isFailure(text)) return failed("roundTrip", model, `does not write: ${text.failure.message}`)
      const read = Schema.decodeResult(codec)(text.success)
      if (Result.isFailure(read)) {
        return failed("roundTrip", text.success, `does not read back: ${read.failure.message}`)
      }
      const again = encodeText(read.success)
      if (Result.isFailure(again) || again.success !== text.success) {
        return failed(
          "roundTrip",
          text.success,
          `reads back to a model written as ${Result.isFailure(again) ? "nothing" : again.success}`
        )
      }
    }
    return { law: "roundTrip", ok: true }
  }).pipe(Effect.catch((e) => Effect.succeed(failed("roundTrip", undefined, thrown(e)))))

/** Applying a diff then its inverse gives back the model, for pairs of models and for each part removed and renamed. */
export const patchInverse = <M, E>(diagram: Diagram.Diagram<M, E>, options?: LawOptions): Effect.Effect<LawResult> =>
  Effect.gen(function*() {
    const models = yield* samples(diagram, options)
    const apply = Patch.apply(diagram)
    const pairs: Array<readonly [M, M]> = []
    for (const [i, before] of models.entries()) {
      const next = models[(i + 1) % models.length]
      if (next !== undefined) pairs.push([before, next])
      const parts = Part.select(diagram)(before, {})
      const part = parts[i % Math.max(1, parts.length)]
      for (
        const edit of part === undefined
          ? []
          : [Patch.remove(diagram)(before, part), Patch.rename(diagram)(before, part, `renamed${i}`)]
      ) {
        const after = apply(before, edit)
        if (Result.isFailure(after)) {
          return failed(
            "patchInverse",
            { before, edit },
            `an edit's own patch does not apply: ${explain(after.failure)}`
          )
        }
        pairs.push([before, after.success])
      }
    }
    for (const [before, after] of pairs) {
      const patch = Patch.diff(diagram)(before, after)
      const there = apply(before, patch)
      const at = { before, after, patch }
      if (Result.isFailure(there)) {
        return failed("patchInverse", at, `the diff does not apply: ${explain(there.failure)}`)
      }
      if (!Keys.same(encode(diagram, there.success), encode(diagram, after))) {
        return failed("patchInverse", at, "applying the diff does not give the other model")
      }
      const inverse = Patch.invert(diagram)(before, patch)
      const back = apply(after, inverse)
      if (Result.isFailure(back)) {
        return failed("patchInverse", { ...at, inverse }, `the inverse does not apply: ${explain(back.failure)}`)
      }
      if (!Keys.same(encode(diagram, back.success), encode(diagram, before))) {
        return failed("patchInverse", { ...at, inverse }, "applying the inverse does not give back the model")
      }
    }
    return { law: "patchInverse", ok: true }
  }).pipe(Effect.catch((e) => Effect.succeed(failed("patchInverse", undefined, thrown(e)))))

/**
 * The look passes `Look.audit`, and authors' colours keep it: every CSS colour name, tinted, is a wash on which the
 * look's text and text2 keep 4.5:1 and its border and edge 3:1, in each scheme, with no problem reported.
 */
export const contrast = (look: Look.Look): LawResult => {
  const found = Look.audit(look)
  if (found.length > 0) return failed("contrast", found, found.map((p) => p.message).join("; "))
  for (const css of Color.names()) {
    const { swatch, problems } = Look.tint(look, css)
    for (const [scheme, palette] of Looks.schemesOf(look)) {
      const wash = scheme === "dark" ? swatch.dark ?? swatch.light : swatch.light
      for (const [token, least] of [["text", 4.5], ["text2", 4.5], ["border", 3], ["edge", 3]] as const) {
        const ratio = Color.ratio(palette[token], wash) ?? 0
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
  return mark === undefined ? Scene.ofPart(scene, name) : [mark]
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

/** The largest of `f` over the points along some marks. */
const most = (marks: ReadonlyArray<Scene.Mark>, f: (p: Scene.Point) => number): number =>
  marks.flatMap(along).reduce((d, p) => Math.max(d, f(p)), 0)

/** The least distance from the points along some marks to others. */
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
  const own = marksOf(scene, part)
  const targets = "apart" in expect ? expect.apart : "near" in expect ? [expect.near] : [expect.inside]
  const missing = [part, ...targets].find((t) => typeof t === "string" && marksOf(scene, t).length === 0)
  if (missing !== undefined) return failed("geometry", { part, ...expect }, `${String(missing)} is not drawn`)
  const name = (t: Scene.Point | Scene.Box | string) =>
    typeof t === "string" ? t : "width" in t ? `${t.x}, ${t.y}, ${t.width} x ${t.height}` : `${t.x}, ${t.y}`
  const check = (d: number, miss: (d: number) => string): LawResult =>
    d <= tolerance
      ? { law: "geometry", ok: true }
      : failed("geometry", { part, ...expect }, `${part} ${miss(Math.round(d * 10) / 10)}`)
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
  return { law: "geometry", ok: true }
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
  const colls = Keys.collsOf(diagram.catalog)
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
      ? p && Patch.remove(diagram)(model, { collection: p.coll.key, id: p.id })
      : kind === 2
      ? p && put(p.coll.key, (l) => l.splice(c.to % l.length, 0, ...l.splice(p.i, 1)))
      : kind === 3
      ? p && Patch.rename(diagram)(model, { collection: p.coll.key, id: p.id }, unused(taken, `${p.id}_${c.to}`))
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
        if (next !== undefined) out.push(next)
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
 * width only with a stroke, a corner no rounder than the box allows). What no one sees (parts, keys, rows, roles,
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
    switch (m._tag) {
      case "Rect": {
        const r = Math.min(m.radius ?? 0, m.width / 2, m.height / 2)
        return [at([m.x, m.y, m.width, m.height]), r > 0 && `r${at([r])}`]
      }
      case "Ellipse":
        return [at([m.cx, m.cy, m.rx, m.ry])]
      case "Path":
        return [at(m.outline.points), m.outline.closed && "z"]
      case "Icon":
        return [at([m.x, m.y, m.size]), m.name]
      case "Text": {
        const f = m.font
        const font = `font=${at([f.size])}/${f.weight ?? 400}${f.style === "italic" ? "/italic" : ""}`
        const leading = m.lines.length > 1 && `leading=${at([(f.lineHeight ?? 1.25) * f.size])}`
        const widths = m.widths.some((w) => w > 0) && `widths=${at(m.widths.map((w) => Math.max(0, w)))}`
        return [at([m.x, m.y]), m.anchor, quote(m.lines.join("\n")), widths, font, leading, quote(f.family)]
      }
    }
  }
  const line = (m: Scene.Mark): string => {
    const p = m.paint
    const ink = m._tag === "Text" ? "text" : m._tag === "Icon" ? "text2" : "none"
    const fill = p?.fill ?? (ink === "none" || token(ink) ? ink : undefined)
    const stroke = p?.stroke === "none" ? undefined : p?.stroke
    for (const t of [fill, stroke]) if (token(t)) used.add(t)
    const words = [m.id, m._tag, ...shape(m), fill !== undefined && `fill=${fill}`]
    if (stroke !== undefined) words.push(`stroke=${stroke}`, `strokeWidth=${at([p?.strokeWidth ?? 1], 100)}`)
    if (p?.dash?.length) words.push(`dash=${at(p.dash, 100)}`)
    if (p?.opacity !== undefined && p.opacity !== 1) words.push(`opacity=${at([p.opacity], 100)}`)
    words.push(m.transform && `transform=${at(m.transform, 100)}`, m.link !== undefined && `link=${m.link}`)
    return words.filter((w) => typeof w === "string").join(" ")
  }
  const marks = scene.marks.map(line)
  const palette = [...used].sort().map((t) => [t, scene.palette[t]?.light, scene.palette[t]?.dark].join(" ").trim())
  const scale = scene.fit.scale === 1 ? "" : ` scale ${at([scene.fit.scale], 100)}`
  return [`${scene.type} ${at([scene.width])}x${at([scene.height])}${scale}`, ...palette, ...marks].join("\n")
}

/**
 * Every law for a type, with the line form as its round trip and `contrast` on its look; `corpus` runs apart, on
 * the type's Mermaid examples.
 */
export const laws = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<ReadonlyArray<LawResult>, never, Text.TextMetrics> =>
  Effect.all([
    drawTotal(diagram, options),
    fitSound(diagram, options),
    patchInverse(diagram, options),
    roundTrip(Data.codec(diagram, "lines"), arbitrary(diagram), options),
    Effect.sync(() => contrast(options?.look ?? Look.standard))
  ], { concurrency: 1 })

// ---------------------------------------------------------------------------------------------------------------
// The corpus law (step 6)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Reads each example through `Mermaid.read([codec])`, so a codec whose `keyword` is not Mermaid's fails, then
 * writes it, reads it back, and draws what it read.
 */
export const corpus = <M>(
  codec: Mermaid.Codec<M>,
  examples: ReadonlyArray<{ readonly name: string; readonly text: string }>
): Effect.Effect<LawResult & { readonly held: number; readonly total: number }> =>
  Effect.gen(function*() {
    const read = Mermaid.read([codec])
    const isModel = Schema.is(codec.diagram)
    const fails = (text: string): Effect.Effect<string | undefined, never, Text.TextMetrics> => {
      const first = read(text)
      if (Result.isFailure(first)) return Effect.succeed(`does not read: ${explain(first.failure)}`)
      const model = first.success.model
      if (!isModel(model)) return Effect.succeed("reads to a model its type refuses")
      const written = Mermaid.write(codec)(model)
      const error = written.problems.find(Problem.isError)
      if (error !== undefined) return Effect.succeed(`does not write: ${error.message}`)
      const again = read(written.text)
      if (Result.isFailure(again)) {
        return Effect.succeed(`does not read back: ${explain(again.failure)}\n${written.text}`)
      }
      const back = again.success.model
      if (!isModel(back) || !Keys.same(encode(codec.diagram, back), encode(codec.diagram, model))) {
        return Effect.succeed(`reads back as another model:\n${written.text}`)
      }
      return Effect.map(Diagram.draw(codec.diagram)(model), ({ problems, scene }) => {
        const broke = problems.find(threw)
        if (broke !== undefined) return `draws with a throw: ${broke.message}`
        return Number.isFinite(scene.width) ? undefined : "draws no scene with a finite size"
      })
    }
    let held = 0
    let failure: LawResult | undefined
    for (const example of examples) {
      const why = yield* fails(example.text)
      if (why === undefined) held++
      else failure ??= failed("corpus", example, why)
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
