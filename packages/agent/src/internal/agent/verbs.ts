/**
 * The six verbs: `guide`, `check`, `draw`, `edit`, `diff` and `moves`, each a request and an answer. A diagram's
 * mistakes are never failures: every verb answers with `problems`, and so does a picture it cannot write.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Assets from "@effect-diagram/render/Assets"
import * as Png from "@effect-diagram/render/Png"
import * as Svg from "@effect-diagram/render/Svg"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import type * as JsonSchema from "effect/JsonSchema"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import {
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
  MovesResult
} from "./agentTypes.ts"
import { capabilities, describeCapabilities } from "./capabilities.ts"
import type { Capabilities } from "./capabilities.ts"
import {
  changesOf,
  decoderOf,
  dedupeProblems,
  encoded,
  linesOf,
  putRef,
  read,
  replyField,
  said,
  sheet,
  sizeOf,
  tooLong
} from "./read.ts"
import { verb } from "./verb.ts"

/** The loop an agent is told to follow, in the server instructions and the skill. */
export const instructions = `Draw diagrams with effect-diagram:
1. guide with a need lists what each type is for: choose one (no diagram is an answer). guide with a type gives an
example in the line form, its JSON Schema and the problem codes.
2. Write the diagram as line-form text (like the example), Mermaid, or {type, model} JSON.
3. check it. Mistakes come back as problems, never errors: each has \`at\` (an id-pointer such as
/edges/a->b/to), \`related\` where the same is wrong at more places, and often a \`fix\` patch for all of
them to send through edit.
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

/** What a word and its plural share: `date` and `dates`, `box` and `boxes`, `category` and `categories`. */
const stem = (word: string): string => String.replace(String.replace(word, /ies$/, "y"), /(?:(?<!s)s|es|e)$/, "")

/** The words of a text that say what it's about, by their stems. */
const wordsOf = (text: string): ReadonlySet<string> =>
  new Set(
    Array.map(
      Array.filter(
        Option.getOrElse(String.match(String.toLowerCase(text), /[a-z][a-z0-9]+/g), (): ReadonlyArray<string> => []),
        (word) => !STOP.has(word)
      ),
      stem
    )
  )

/** The names of the definitions a part of a JSON Schema refers to, in the order it names them. */
const refsOf = (node: unknown): ReadonlyArray<string> =>
  Array.isArray(node)
    ? Array.flatMap(node, refsOf)
    : Predicate.isObject(node)
    ? Array.flatMap(Record.toEntries(node), ([key, value]) =>
      key === "$ref" && Predicate.isString(value) ? [String.replace(value, "#/$defs/", "")] : refsOf(value))
    : []

/** The definitions every type has, for its colours and its layout: large, and last to be read. */
const isShared = (name: string): boolean => String.startsWith(name, "Look") || String.startsWith(name, "Layout")

/**
 * A type's JSON Schema with its definitions in the order one reads them: the model, the parts it names, what those
 * name, and after all of them the look and the layout every type shares.
 */
const inReadingOrder = (
  document: JsonSchema.Document<"draft-2020-12">
): JsonSchema.Document<"draft-2020-12"> => {
  const first = refsOf(document.schema)
  const own = Array.filter(first, (ref) => !isShared(ref))
  const shared = Array.filter(first, isShared)
  const next = () => own.shift() ?? shared.shift()
  const ordered: Record<string, JsonSchema.JsonSchema> = {}
  for (let name = next(); name !== undefined; name = next()) {
    const definition = document.definitions[name]
    if (definition === undefined || ordered[name] !== undefined) continue
    ordered[name] = definition
    for (const ref of refsOf(definition)) (isShared(ref) ? shared : own).push(ref)
  }
  return { ...document, definitions: { ...ordered, ...document.definitions } }
}

export const guide = /*#__PURE__*/ verb({
  verb: "guide",
  description:
    "What each diagram type is for, to choose one for a need (no diagram is an answer), or one type's example, JSON " +
    "Schema and codes.",
  params: GuideParams,
  result: GuideResult,
  refused: (problems) => ({ _tag: "Refused", advice: Problem.summary(problems) }),
  run: /*#__PURE__*/ Effect.fnUntraced(function*(params) {
    const served = yield* Diagram.Types
    const types = Array.map(served, (t) => {
      const d = Diagram.typeOf(t)
      return { type: d.name, use: d.guide.use, avoid: d.guide.avoid }
    })
    const advice = instructionsFor(yield* capabilities)
    if (params.type !== undefined) {
      const name = params.type
      return Option.match(Diagram.byName(served, name), {
        onNone: (): GuideResult => ({
          _tag: "Types",
          types,
          advice: `No type here is named ${name}: pick one of these.`
        }),
        onSome: (d): GuideResult => ({
          _tag: "Type",
          type: d.name,
          advice,
          example: linesOf(d, d.guide.example),
          schema: inReadingOrder(Diagram.toJsonSchema(d)),
          codes: [...Problem.codes, ...d.codes]
        })
      })
    }
    if (params.need === undefined) return { _tag: "Types", types, advice }
    const df = new Map<string, number>()
    for (const t of types) for (const w of wordsOf(t.use)) df.set(w, (df.get(w) ?? 0) + 1)
    const idf = (w: string) => Math.log((types.length + 1) / (df.get(w) ?? 1))
    const need = wordsOf(params.need)
    // A word both sentences have, as gantt's `dates`, is what the type is for.
    const score = (t: (typeof types)[number]) => {
      const use = wordsOf(t.use)
      const avoid = wordsOf(t.avoid)
      const named = need.has(stem(String.toLowerCase(t.type))) ? 3 * Math.log(types.length + 1) : 0
      return Array.reduce([...need], named, (s, w) => s + (use.has(w) ? idf(w) : avoid.has(w) ? -idf(w) : 0))
    }
    // Every type, for the reader to choose from: shared words put some first, and are too weak to choose by.
    return {
      _tag: "Types",
      types: Array.sortWith(types, score, Order.flip(Order.Number)),
      advice:
        "Those that share words with the need, if any do, come first, which is no choice yet: go by what each is for. " +
        "Where none fits, no diagram is an answer: prose or a table may say it better, and in code " +
        "effect-diagram/Visual draws a graphic of your own."
    }
  })
})

export const check = /*#__PURE__*/ verb({
  verb: "check",
  description: "Checks a diagram: problems with their fixes, the salvaged diagram and a one-line summary.",
  params: CheckParams,
  result: CheckResult,
  refused: (problems) => ({ ok: false, problems, summary: Problem.summary(problems) }),
  run: /*#__PURE__*/ Effect.fnUntraced(function*(params) {
    const r = yield* read(params.diagram)
    const problems = [...r.problems, ...Diagram.problems(r.diagram, r.model, { budget: r.budget })]
    const { model } = Diagram.salvage(r.diagram, r.model, { budget: r.budget })
    const shared = {
      type: r.diagram.name,
      problems,
      ...replyField(r.diagram, model, params.reply),
      summary: `${r.diagram.name}, ${sizeOf(r.diagram, encoded(r.diagram, model))}: ${Problem.summary(problems)}`,
      ref: yield* putRef(r.diagram, r.model)
    }
    return Array.some(problems, Problem.isError) ? { ok: false, ...shared } : { ok: true, ...shared }
  })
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
          Effect.fromOption(Assets.sizeOf(r.bytes)),
          () => new Assets.AssetError({ href, reason: "its size does not read" })
        ))
  })
}

/** What a scene written as a picture gives: PNG bytes, SVG text, or neither; and the problems writing it found. */
export type Written =
  | { readonly _tag: "Png"; readonly png: Uint8Array; readonly problems: ReadonlyArray<Problem.Problem> }
  | { readonly _tag: "Svg"; readonly svg: string; readonly problems: ReadonlyArray<Problem.Problem> }
  | { readonly _tag: "Refused"; readonly problems: ReadonlyArray<Problem.Problem> }

/** Whether a scene was written as neither. */
export const isRefused = /*#__PURE__*/ Data.taggedEnum<Written>().$is("Refused")

const NO_RASTERIZER = "PNG drawing unavailable: no rasterizer provided, so this is the SVG; provide Png.layerWasm or" +
  " Png.layerNative to draw PNGs"

/**
 * A scene written as `as` asks: a PNG, or the SVG with a note where the program has no rasterizer (PNG is an
 * optional capability). Its pictures are read once, through `Assets` where the program has one; each that nothing
 * resolves is a `missing-image` problem, and a writer's failure a warning.
 */
export const write = /*#__PURE__*/ Effect.fnUntraced(function*(
  scene: Scene.Scene,
  as: "png" | "svg",
  options: { readonly scheme?: "light" | "dark" | undefined; readonly look?: Look.Look | undefined }
) {
  const images = Array.filter(scene.marks, Scene.isImage)
  const found = yield* Assets.findAll(Array.dedupe(Array.map(images, (m) => m.href)))
  const missing = missingImages(images, found)
  const failed = (kind: string, more: ReadonlyArray<Problem.Problem>) => (e: { readonly reason: string }): Written => ({
    _tag: "Refused",
    problems: [...missing, ...more, said("unsupported", `no ${kind}: ${e.reason}`, "warning")]
  })
  const rasterizer = yield* Effect.serviceOption(Png.Rasterizer)
  const note = as === "png" && Option.isNone(rasterizer) ? [said("unsupported", NO_RASTERIZER, "warning")] : []
  const written = as === "png" && Option.isSome(rasterizer)
    ? Png.write(scene, { scheme: options.scheme, look: options.look }).pipe(
      Effect.provideService(Png.Rasterizer, rasterizer.value),
      Effect.match({
        onFailure: failed("PNG", []),
        onSuccess: (png): Written => ({ _tag: "Png", png, problems: missing })
      })
    )
    : Effect.match(Svg.writeSelfContained(scene, { scheme: options.scheme ?? "light" }), {
      onFailure: failed("SVG", note),
      onSuccess: (svg): Written => ({ _tag: "Svg", svg, problems: [...missing, ...note] })
    })
  return yield* Effect.provideService(written, Assets.Assets, settled(found))
})

export const draw = /*#__PURE__*/ verb({
  verb: "draw",
  description: "Draws a diagram: a PNG to look at, SVG, the scene, the parts with their boxes, or words.",
  params: DrawParams,
  result: DrawResult,
  pictured: true,
  refused: (problems) => ({ _tag: "Refused", problems, words: Problem.summary(problems) }),
  run: /*#__PURE__*/ Effect.fnUntraced(function*(params) {
    const r = yield* read(params.diagram)
    const ref = yield* putRef(r.diagram, r.model)
    const look = params.look === undefined ? undefined : Look.merge(Look.standard, params.look)
    const widths = params.widths !== undefined && params.widths.length > 0 ? params.widths.slice(0, 6) : [params.width]
    const drawn = yield* Effect.forEach(widths, (width) => Diagram.drawUnknown(r.diagram, r.model, { width, look }), {
      concurrency: 1
    })
    const scene = drawn[0]?.scene ?? Scene.empty(0, 0)
    // A drawing that failed is an empty scene, which says nothing: the words are the model's all the same, and none
    // where the type's `describe` throws, as the draw has said.
    const words = scene.description || Result.getOrElse(
      Result.try(() => Diagram.describe(r.diagram, Diagram.salvage(r.diagram, r.model, { budget: r.budget }).model)),
      () => ""
    )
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
    return { ...base, ...written, problems: [...base.problems, ...written.problems] }
  })
})

const unedited = (problems: ReadonlyArray<Problem.Problem>) =>
  ({ ok: false, problems, changes: `nothing changed: ${Problem.summary(problems)}`, undo: [] }) as const

export const edit = /*#__PURE__*/ verb({
  verb: "edit",
  description: "Edits a diagram with JSON Patch or line-form lines: the new diagram, its problems and the undo.",
  params: EditParams,
  result: EditResult,
  refused: unedited,
  run: /*#__PURE__*/ Effect.fnUntraced(function*(params) {
    const { budget, diagram, model, problems } = yield* read(params.diagram)
    const edited = Result.gen(function*() {
      if (params.ops !== undefined && params.lines !== undefined) {
        return yield* Result.fail(Problem.invalid([said("wrong-value", "pass either ops or lines, not both")]))
      }
      const { maxSource } = Kernel.limits(budget)
      const { lines = "" } = params
      if (lines.length > maxSource) return yield* Result.fail(tooLong(lines.length, maxSource))
      const ops = params.ops ?? (yield* Patch.fromLines(diagram)(model, lines))
      return { ops, next: yield* Patch.applyUnknown(diagram)(model, ops, { budget }) }
    })
    if (Result.isFailure(edited)) {
      return {
        ...unedited([...problems, ...edited.failure.problems]),
        ...replyField(diagram, Diagram.salvage(diagram, model, { budget }).model, params.reply),
        ref: yield* putRef(diagram, model)
      }
    }
    const { next, ops } = edited.success
    const decoded = decoderOf(diagram.schema)(model)
    return {
      ok: true,
      problems: [...problems, ...Diagram.problems(diagram, encoded(diagram, next), { budget })],
      ...replyField(diagram, next, params.reply),
      changes: changesOf(diagram, ops),
      undo: Result.isSuccess(decoded)
        ? Patch.diff(diagram)(next, decoded.success)
        : Result.getOrElse(Patch.invert(diagram)(model, ops), () => []),
      ref: yield* putRef(diagram, next)
    }
  })
})

export const diff = /*#__PURE__*/ verb({
  verb: "diff",
  description: "Compares two diagrams of one type by key: in words, as a patch, or as a picture.",
  params: DiffParams,
  result: DiffResult,
  pictured: true,
  refused: (problems) => ({ problems, words: Problem.summary(problems), patch: [] }),
  run: /*#__PURE__*/ Effect.fnUntraced(function*(params) {
    const before = yield* Effect.result(read(params.before))
    const after = yield* Effect.result(read(params.after))
    if (Result.isFailure(before) || Result.isFailure(after)) {
      return yield* Problem.invalid(Array.flatMap(Array.getFailures([before, after]), (e) => e.problems))
    }
    const a = before.success
    const b = after.success
    if (a.diagram !== b.diagram) {
      const words = `before is a ${a.diagram.name} and after a ${b.diagram.name}: diff takes one type`
      const answer: DiffResult = { problems: [said("wrong-value", words)], words, patch: [] }
      return answer
    }
    const sx = Diagram.salvage(a.diagram, a.model, { budget: a.budget })
    const sy = Diagram.salvage(b.diagram, b.model, { budget: b.budget })
    const patch = Patch.diff(a.diagram)(sx.model, sy.model)
    const result: DiffResult = {
      problems: [...a.problems, ...sx.problems, ...b.problems, ...sy.problems],
      words: changesOf(a.diagram, patch),
      patch
    }
    if (params.as !== "png") return result
    const sides = yield* Effect.forEach([sx.model, sy.model], (m) => Diagram.drawTotal(a.diagram, m), {
      concurrency: 1
    })
    const { _tag: _, problems, ...picture } = yield* write(sheet(Array.map(sides, (s) => s.scene)), "png", {})
    return { ...result, ...picture, problems: [...result.problems, ...problems] }
  })
})

export const moves = /*#__PURE__*/ verb({
  verb: "moves",
  description: "The states a drag of one part can reach, each with its patch.",
  params: MovesParams,
  result: MovesResult,
  refused: (problems) => ({ problems, choices: [] }),
  run: /*#__PURE__*/ Effect.fnUntraced(function*(params) {
    const r = yield* read(params.diagram)
    const { model, problems } = Diagram.salvage(r.diagram, r.model, { budget: r.budget })
    const { scene } = yield* Diagram.drawTotal(r.diagram, model)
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
      return yield* Problem.invalid([...found, said("dangling-ref", `no part here is ${params.part}`)])
    }
    const key = drawn.value
    // Every choice the part's drags reach (`DragTarget.moves`): a line pressed at each end, as the board grabs it there
    // (each end's choices name it: `end:from:nodes/b`), any other part at its centre; the type's drags over the
    // generated ones.
    const partRef = Option.getOrElse(Part.fromKey(key), () => ({ collection: "", id: key }))
    const choices = Array.map(
      DragTarget.moves(r.diagram, model, scene, partRef),
      (c): MovesResult["choices"][number] => ({ key: c.key, label: c.label, patch: c.patch })
    )
    return { problems: found, choices }
  })
})
