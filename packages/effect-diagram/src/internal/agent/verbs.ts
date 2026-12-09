/**
 * The six verbs: `guide`, `check`, `draw`, `edit`, `diff` and `moves`, each a request and an answer. A diagram's
 * mistakes are never failures: every verb answers with `problems`, and so does a picture it cannot write.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Assets from "../../Assets.ts"
import * as Diagram from "../../Diagram.ts"
import * as Kernel from "../../Kernel.ts"
import * as Look from "../../Look.ts"
import * as Part from "../../Part.ts"
import * as Patch from "../../Patch.ts"
import * as Png from "../../Png.ts"
import * as Problem from "../../Problem.ts"
import * as Scene from "../../Scene.ts"
import * as Svg from "../../Svg.ts"
import type * as Text from "../../Text.ts"
import * as Catalog from "../drag/catalog/generate.ts"
import * as Engine from "../drag/engine.ts"
import * as Memory from "../drag/memory.ts"
import * as Nodes from "../drag/nodes.ts"
import * as Served from "../run/served.ts"
import type {
  CheckParams,
  CheckResult,
  DiffParams,
  DiffResult,
  DrawParams,
  DrawResult,
  EditParams,
  EditResult,
  GuideParams,
  GuideResult,
  MovesParams,
  MovesResult,
  Refs,
  Requirements
} from "./agentTypes.ts"
import { capabilities, describeCapabilities } from "./capabilities.ts"
import type { Capabilities } from "./capabilities.ts"
import {
  changesOf,
  dedupeProblems,
  encoded,
  errors,
  isRead,
  linesOf,
  linesPatch,
  problemsOf,
  putRef,
  read,
  replyField,
  said,
  sheet,
  sizeOf
} from "./read.ts"

/** The loop an agent is told to follow, in the server instructions and the skill. */
export const instructions = `Draw diagrams with effect-diagram:
1. guide with a need picks a type (no diagram is an answer); guide with a type gives its JSON Schema, an example
in the line form and the problem codes.
2. Write the diagram as line-form text (like the example), Mermaid, or {type, model} JSON.
3. check it. Mistakes come back as problems, never errors: each has \`at\` (an id-pointer such as
/edges/a->b/to) and often a \`fix\` patch to send through edit.
4. draw it as a png and look at it; \`widths\` shows how it re-forms in narrow rooms.
5. edit with JSON Patch or line-form lines (one part per line, -key removes); send {ref} rather than the
whole diagram again, and keep \`undo\` to step back.`

/** The loop to follow, then what the host can do: the MCP server's instructions, and `guide`'s advice. */
export const instructionsFor = (can: Capabilities): string => `${instructions}\n\n${describeCapabilities(can)}`

// dprint-ignore: English glue words ignored when ranking types by a need
const STOP = /*#__PURE__*/ new Set([
  "of", "to", "in", "is", "it", "on", "by", "as", "at", "or", "an", "be", "we", "he", "so", "no", "up", "if", "do",
  "my", "me", "us", "am", "go", "the", "and", "for", "with", "that", "from", "this", "into", "its", "are", "not", "one",
  "two", "how", "what", "who", "can", "all", "has", "have", "our", "your", "their", "they", "them", "than", "then",
  "also", "only", "more", "most", "other", "some", "any", "but", "about", "each"
])

export const guide: (params: GuideParams) => Effect.Effect<GuideResult> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Agent/guide"
)(function*(params) {
  const all = Array.map(yield* Diagram.Types, Served.typeOf)
  const types = Array.map(all, (d) => ({ type: d.name, use: d.guide.use, avoid: d.guide.avoid }))
  const advice = instructionsFor(yield* capabilities)
  if (params.type !== undefined) {
    const name = params.type
    return Option.match(Array.findFirst(all, (t) => t.name === name), {
      onNone: (): GuideResult => ({
        _tag: "Types",
        types,
        advice: `No type here is named ${name}: pick one of these.`
      }),
      onSome: (d): GuideResult => ({
        _tag: "Type",
        type: d.name,
        advice,
        schema: Diagram.toJsonSchema(d),
        example: linesOf(d, d.guide.example),
        codes: [...Problem.codes, ...d.codes]
      })
    })
  }
  if (params.need === undefined) return { _tag: "Types", types, advice }
  const words = (s: string) =>
    new Set(
      Array.filter(
        Option.getOrElse(String.match(String.toLowerCase(s), /[a-z][a-z0-9]+/g), (): ReadonlyArray<string> => []),
        (w) => !STOP.has(w)
      )
    )
  const df = new Map<string, number>()
  for (const t of types) for (const w of words(t.use)) df.set(w, (df.get(w) ?? 0) + 1)
  const idf = (w: string) => Math.log((types.length + 1) / (df.get(w) ?? 1))
  const need = words(params.need)
  const sum = (ws: ReadonlySet<string>) => Array.reduce([...ws], 0, (s, w) => s + (need.has(w) ? idf(w) : 0))
  const score = (t: (typeof types)[number]) =>
    sum(words(t.use)) - sum(words(t.avoid)) +
    (need.has(String.toLowerCase(t.type)) ? 3 * Math.log(types.length + 1) : 0)
  const ranked = Array.filter(Array.map(types, (t) => ({ t, s: score(t) })), (x) => x.s > 0).sort((a, b) => b.s - a.s)
  const best = ranked[0]?.t
  return best === undefined
    ? {
      _tag: "Types",
      types,
      advice: "No type fits these words: no diagram is an answer, and prose or a table may say it better."
    }
    : { _tag: "Types", types: Array.map(ranked.slice(0, 3), (x) => x.t), advice: `${best.type} fits best: ${best.use}` }
})

export const check: (params: CheckParams) => Effect.Effect<CheckResult, never, Refs> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Agent/check"
)(function*(params) {
  const r = yield* read(params.diagram)
  if (!isRead(r)) return { ok: false, problems: r, summary: errors(r) }
  const problems = [...r.problems, ...Diagram.problems(r.diagram)(r.model, { budget: r.budget })]
  const { model } = Diagram.salvage(r.diagram)(r.model, { budget: r.budget })
  const shared = {
    type: r.diagram.name,
    problems,
    ...replyField(r.diagram, model, params.reply),
    summary: `${r.diagram.name}, ${sizeOf(r.diagram, encoded(r.diagram, model))}: ${errors(problems)}`,
    ref: yield* putRef(r.diagram, r.model)
  }
  return Array.some(problems, Problem.isError) ? { ok: false, ...shared } : { ok: true, ...shared }
})

/** A `missing-image` problem for each picture nothing resolves, at the first part showing it. */
const missingImages = (images: ReadonlyArray<Scene.Image>, found: Assets.Found): ReadonlyArray<Problem.Problem> =>
  Array.map([...found.missing], ([href, e]) => {
    const part = Array.findFirst(images, (m) => (m.href === href ? Option.fromUndefinedOr(m.part) : Option.none()))
    return Problem.make(
      "missing-image",
      Option.match(part, { onNone: () => "", onSome: (p) => `/${p}` }),
      `the picture at ${e.href} does not load (${e.reason}); it draws as a placeholder`
    )
  })

/**
 * An `Assets` that answers from what `findAll` read, so a writer reads no picture a second time and draws a
 * placeholder exactly where the answer has a `missing-image` problem.
 */
const settled = (found: Assets.Found): Assets.Assets["Service"] => {
  const resolve = (href: string): Effect.Effect<Assets.Resolved, Assets.AssetError> =>
    Effect.mapError(
      Effect.fromOption(Option.fromUndefinedOr(found.pictures.get(href))),
      () => found.missing.get(href) ?? new Assets.AssetError({ href, reason: "the answer did not read it" })
    )
  return Assets.Assets.of({
    resolve,
    probe: (href) =>
      Effect.flatMap(resolve(href), (r) =>
        Effect.mapError(
          Effect.fromOption(Option.fromUndefinedOr(Assets.sizeOf(r.bytes))),
          () => new Assets.AssetError({ href, reason: "its size does not read" })
        ))
  })
}

/** What a scene written as a picture gives: PNG bytes, SVG text, or neither; and the problems writing it found. */
type Written =
  | { readonly _tag: "Png"; readonly png: Uint8Array; readonly problems: ReadonlyArray<Problem.Problem> }
  | { readonly _tag: "Svg"; readonly svg: string; readonly problems: ReadonlyArray<Problem.Problem> }
  | { readonly _tag: "Neither"; readonly problems: ReadonlyArray<Problem.Problem> }

const NO_RASTERIZER = "PNG drawing unavailable: no rasterizer provided, so this is the SVG; provide Png.layerWasm or" +
  " Png.layerNative to draw PNGs"

/**
 * A scene written as `as` asks: a PNG, or the SVG with a note where the program has no rasterizer (PNG is an
 * optional capability). Its pictures are read once, through `Assets` where the program has one; each that nothing
 * resolves is a `missing-image` problem, and a writer's failure a warning.
 */
const write = /*#__PURE__*/ Effect.fnUntraced(function*(
  scene: Scene.Scene,
  as: "png" | "svg",
  options: { readonly scheme?: "light" | "dark" | undefined; readonly look?: Look.Look | undefined }
) {
  const images = Array.filter(scene.marks, (m): m is Scene.Image => m._tag === "Image")
  const found = yield* Assets.findAll(Array.dedupe(Array.map(images, (m) => m.href)))
  const missing = missingImages(images, found)
  const failed = (kind: string, more: ReadonlyArray<Problem.Problem>) => (e: { readonly reason: string }): Written => ({
    _tag: "Neither",
    problems: [...missing, ...more, said("unsupported", `no ${kind}: ${e.reason}`, "warning")]
  })
  const rasterizer = yield* Effect.serviceOption(Png.Rasterizer)
  const note = as === "png" && Option.isNone(rasterizer) ? [said("unsupported", NO_RASTERIZER, "warning")] : []
  const written = as === "png" && Option.isSome(rasterizer)
    ? Effect.match(Png.write(scene, { scheme: options.scheme, look: options.look }), {
      onFailure: failed("PNG", []),
      onSuccess: (png): Written => ({ _tag: "Png", png, problems: missing })
    })
    : Effect.match(Svg.writeSelfContained(scene, { scheme: options.scheme ?? "light" }), {
      onFailure: failed("SVG", note),
      onSuccess: (svg): Written => ({ _tag: "Svg", svg, problems: [...missing, ...note] })
    })
  return yield* Effect.provideService(written, Assets.Assets, settled(found))
})

export const draw: (params: DrawParams) => Effect.Effect<DrawResult, never, Requirements> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Agent/draw"
)(function*(params) {
  const r = yield* read(params.diagram)
  if (!isRead(r)) return { _tag: "Refused", problems: r, words: errors(r) }
  const ref = yield* putRef(r.diagram, r.model)
  const look = params.look === undefined ? undefined : Look.merge(Look.standard, params.look)
  const widths = params.widths !== undefined && params.widths.length > 0 ? params.widths.slice(0, 6) : [params.width]
  const drawn = yield* Effect.forEach(widths, (width) => Diagram.drawUnknown(r.diagram)(r.model, { width, look }), {
    concurrency: 1
  })
  const scene = drawn[0]?.scene ?? Scene.empty(0, 0)
  // A served type whose drawing says nothing is described from its catalog.
  const words = scene.description ||
    Diagram.describe(r.diagram)(Diagram.salvage(r.diagram)(r.model, { budget: r.budget }).model)
  const base = { problems: dedupeProblems([...r.problems, ...Array.flatMap(drawn, (d) => d.problems)]), words, ref }
  const as = params.as ?? "png"
  if (as === "words") return { _tag: "Words", ...base }
  if (as === "scene") return { _tag: "Scene", ...base, scene }
  if (as === "parts") {
    const parts = Array.map(Scene.parts(scene), (p) => {
      const tokens = Option.match(String.indexOf(p.part, "/"), {
        onNone: () => [p.part],
        onSome: (cut) => [String.slice(p.part, 0, cut), String.slice(p.part, cut + 1)]
      })
      const box: readonly [number, number, number, number] = [p.box.x, p.box.y, p.box.width, p.box.height]
      return {
        at: Part.pointer(tokens),
        role: p.role,
        label: p.label,
        box
      }
    })
    return { _tag: "Parts", ...base, parts }
  }
  const written = yield* write(sheet(Array.map(drawn, (d) => d.scene)), as, { scheme: params.scheme, look })
  const problems = [...base.problems, ...written.problems]
  return written._tag === "Png"
    ? { _tag: "Png", ...base, problems, png: written.png }
    : written._tag === "Svg"
    ? { _tag: "Svg", ...base, problems, svg: written.svg }
    : { _tag: "Refused", ...base, problems }
})

export const edit: (params: EditParams) => Effect.Effect<EditResult, never, Refs> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Agent/edit"
)(function*(params) {
  const r = yield* read(params.diagram)
  const refused = (ps: ReadonlyArray<Problem.Problem>) => ({
    ok: false as const,
    problems: ps,
    changes: `nothing changed: ${errors(ps)}`,
    undo: [] as const
  })
  if (!isRead(r)) return refused(r)
  const failWith = (ps: ReadonlyArray<Problem.Problem>) =>
    Effect.map(putRef(r.diagram, r.model), (id): EditResult => ({
      ...refused([...r.problems, ...ps]),
      ...replyField(r.diagram, Diagram.salvage(r.diagram)(r.model, { budget: r.budget }).model, params.reply),
      ref: id
    }))
  if (params.ops !== undefined && params.lines !== undefined) {
    return yield* failWith([said("wrong-value", "pass either ops or lines, not both")])
  }
  const ops = params.ops ?? linesPatch(r.diagram, r.model, params.lines ?? "", Kernel.limits(r.budget).maxSource)
  if ("code" in ops) return yield* failWith([ops])
  const next = Patch.applyUnknown(r.diagram)(r.model, ops, { budget: r.budget })
  if (Result.isFailure(next)) return yield* failWith(problemsOf(next.failure))
  const decoded = Schema.decodeUnknownResult(r.diagram)(r.model)
  const undo = Result.isSuccess(decoded)
    ? Patch.diff(r.diagram)(next.success, decoded.success)
    : Result.getOrElse(Patch.invert(r.diagram)(r.model, ops), () => [])
  return {
    ok: true,
    problems: [...r.problems, ...Diagram.problems(r.diagram)(encoded(r.diagram, next.success), { budget: r.budget })],
    ...replyField(r.diagram, next.success, params.reply),
    changes: changesOf(r.diagram, ops),
    undo,
    ref: yield* putRef(r.diagram, next.success)
  }
})

export const diff: (params: DiffParams) => Effect.Effect<DiffResult, never, Requirements> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Agent/diff"
)(function*(params) {
  const [a, b] = [yield* read(params.before), yield* read(params.after)]
  if (!isRead(a) || !isRead(b)) {
    const problems = [...(isRead(a) ? [] : a), ...(isRead(b) ? [] : b)]
    return { problems, words: errors(problems), patch: [] }
  }
  if (a.diagram !== b.diagram) {
    const p = said("wrong-value", `before is a ${a.diagram.name} and after a ${b.diagram.name}: diff takes one type`)
    return { problems: [p], words: p.message, patch: [] }
  }
  const sx = Diagram.salvage(a.diagram)(a.model, { budget: a.budget })
  const sy = Diagram.salvage(b.diagram)(b.model, { budget: b.budget })
  const patch = Patch.diff(a.diagram)(sx.model, sy.model)
  const result: DiffResult = {
    problems: [...a.problems, ...sx.problems, ...b.problems, ...sy.problems],
    words: changesOf(a.diagram, patch),
    patch
  }
  if (params.as !== "png") return result
  const sides = yield* Effect.forEach([sx.model, sy.model], (m) => Diagram.draw(a.diagram)(m), { concurrency: 1 })
  const written = yield* write(sheet(Array.map(sides, (s) => s.scene)), "png", {})
  const problems = [...result.problems, ...written.problems]
  return written._tag === "Png"
    ? { ...result, problems, png: written.png }
    : written._tag === "Svg"
    ? { ...result, problems, svg: written.svg }
    : { ...result, problems }
})

/** A press at a part's centre, as the board tests whether a part moves. */
const CENTRE: Memory.Grab = { _tag: "Body", u: 0.5, v: 0.5 }
const ENDS: ReadonlyArray<Memory.Grab> = [{ _tag: "End", end: "from" }, { _tag: "End", end: "to" }]

export const moves: (params: MovesParams) => Effect.Effect<MovesResult, never, Refs | Text.TextMetrics> =
  /*#__PURE__*/ Effect.fn("effect-diagram/Agent/moves")(function*(params) {
    const r = yield* read(params.diagram)
    if (!isRead(r)) return { problems: r, choices: [] }
    const { model, problems } = Diagram.salvage(r.diagram)(r.model, { budget: r.budget })
    const { scene } = yield* Diagram.draw(r.diagram)(model)
    const keys = Array.map(Scene.parts(scene), (p) => p.part)
    // A part by its id-pointer, or by its key or its id alone.
    const idOf = (k: string) =>
      Option.match(String.indexOf(k, "/"), { onNone: () => k, onSome: (cut) => String.slice(k, cut + 1) })
    const named = String.startsWith(params.part, "/")
      ? Option.map(Part.fromPointer(r.diagram)(model, params.part), Part.key)
      : Array.findFirst(keys, (k) => k === params.part || idOf(k) === params.part)
    const found = [...r.problems, ...problems]
    const drawn = Option.filter(named, (k) => Array.contains(keys, k))
    if (Option.isNone(drawn)) {
      return { problems: [...found, said("dangling-ref", `no part here is ${params.part}`)], choices: [] }
    }
    const key = drawn.value
    // A line is pressed at each end, as the board grabs it there (each end's states name it: `end:from:nodes/b`);
    // any other part at its centre. The engine's spec for each press (the type's drags over the generated ones).
    const partRef = Option.getOrElse(Part.fromKey(key), () => ({ collection: "", id: key }))
    const choices = new Map<string, MovesResult["choices"][number]>()
    for (const press of Catalog.hasEnds(r.diagram.catalog, partRef.collection) ? ENDS : [CENTRE]) {
      const grab = Engine.grabAt(r.diagram, scene, partRef, Memory.grabIn(scene, key, press) ?? { x: 0, y: 0 })
      for (const c of Nodes.reach(Engine.specFor(r.diagram, undefined, grab)(model, scene, key))) {
        if (!choices.has(c.key)) choices.set(c.key, { key: c.key, label: c.label, patch: c.patch })
      }
    }
    return { problems: found, choices: [...choices.values()] }
  })
