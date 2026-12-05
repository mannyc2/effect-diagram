/**
 * The agent surface: verbs, each a pair of Schemas, defined once and served everywhere.
 *
 * | verb    | what it does                                                                 |
 * |---------|------------------------------------------------------------------------------|
 * | `guide` | which type fits a need ("no diagram" is an answer); one type's schema, example and codes |
 * | `check` | problems with fixes, the salvaged model, a one-line summary                   |
 * | `draw`  | a PNG to look at, SVG, the scene, the parts with their boxes, or words; `widths` for a contact sheet |
 * | `edit`  | JSON Patch (id-pointers welcome) or line-form lines in; the new diagram, problems, the undo |
 * | `diff`  | two diagrams compared by key, in words, as a patch or as a picture            |
 * | `moves` | the states a drag of one part can reach, each with its key, label and patch          |
 *
 * The contract is the `RpcGroup` (`Verbs`): served in a worker or over HTTP, called with RpcClient, tested with
 * RpcTest. The effect/ai `Toolkit` is derived from it for MCP and for any LanguageModel; the CLI's commands are
 * derived from the same Schemas. MCP serves `guide`, `check`, `draw` and `edit` by default. The types served are
 * `Diagram.Types`, which the host provides.
 *
 * Diagram mistakes are never tool errors: every verb succeeds with `problems`, so the model reads them as data and
 * fixes them in its next call. Answers carry diagrams in the line form by default, the cheapest to read back, and a
 * `ref`, so the next call can send `{ "ref": "d7f3a01" }` instead of the whole diagram.
 *
 * Its types expose Effect modules that Effect 4 marks unstable (`rpc`, `ai`, `http`, `Stdio`), so the module is
 * tagged unstable and the root barrel does not re-export it: import `effect-diagram/Agent`.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as McpProtocol from "effect/ai/McpProtocol"
import * as McpServer from "effect/ai/McpServer"
import * as Skill from "effect/ai/Skill"
import * as Tool from "effect/ai/Tool"
import * as Toolkit from "effect/ai/Toolkit"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as HttpRouter from "effect/http/HttpRouter"
import type * as JsonSchema from "effect/JsonSchema"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Rpc from "effect/rpc/Rpc"
import * as RpcGroup from "effect/rpc/RpcGroup"
import * as Schema from "effect/Schema"
import type * as Stdio from "effect/Stdio"
import * as Diagram from "./Diagram.ts"
import * as Core from "./internal/drag.ts"
import * as Gen from "./internal/dragGen.ts"
import * as Engine from "./internal/dragStart.ts"
import { hash } from "./internal/hash.ts"
import * as Keys from "./internal/keys.ts"
import * as Lines from "./internal/lines.ts"
import * as Look from "./Look.ts"
import * as Mermaid from "./Mermaid.ts"
import * as Part from "./Part.ts"
import * as Patch from "./Patch.ts"
import * as Png from "./Png.ts"
import * as Problem from "./Problem.ts"
import * as Scene from "./Scene.ts"
import * as Svg from "./Svg.ts"
import type * as Text from "./Text.ts"

const opt = Schema.optional
const json = /*#__PURE__*/ Schema.encodeSync(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))
const about = <S extends Schema.Top>(schema: S, description: string): S["Rebuild"] => schema.annotate({ description })

/** A diagram in a request: a model with its type, Mermaid or line-form text (told apart by the first line), or a ref. */
export const Input = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.Struct({ type: Schema.String, model: Schema.Unknown }),
  Schema.String,
  /*#__PURE__*/ Schema.Struct({ ref: Schema.String })
]).annotate({
  description: "The diagram: {type, model}, Mermaid or line-form text, or {ref} from an earlier answer"
})
export type Input = typeof Input.Type

/** How an answer carries the diagram back. */
export const Reply = /*#__PURE__*/ Schema.Literals(["lines", "json", "none"])
const reply = /*#__PURE__*/ about(
  /*#__PURE__*/ opt(Reply),
  "How the answer carries the diagram: lines (the line form, the default), json, or none"
)
export type Reply = typeof Reply.Type

const problems = /*#__PURE__*/ Schema.Array(Problem.Problem)
const ref = /*#__PURE__*/ about(Schema.String, "Send {ref} instead of the whole diagram next time")
const png = /*#__PURE__*/ opt(Schema.Uint8Array)

export const GuideParams = /*#__PURE__*/ Schema.Struct({
  type: /*#__PURE__*/ about(/*#__PURE__*/ opt(Schema.String), "A type's name: its JSON Schema, example and codes"),
  need: /*#__PURE__*/ about(/*#__PURE__*/ opt(Schema.String), "What the picture must show, in words: which type fits")
})
export type GuideParams = typeof GuideParams.Type

export const GuideResult = /*#__PURE__*/ Schema.Struct({
  types: /*#__PURE__*/ opt(/*#__PURE__*/ Schema.Array(
    /*#__PURE__*/ Schema.Struct({ type: Schema.String, use: Schema.String, avoid: Schema.String })
  )),
  advice: /*#__PURE__*/ opt(Schema.String),
  schema: /*#__PURE__*/ opt(/*#__PURE__*/ Schema.Struct({
    dialect: /*#__PURE__*/ Schema.Literal("draft-2020-12"),
    schema: /*#__PURE__*/ Schema.Record(Schema.String, Schema.Unknown),
    definitions: /*#__PURE__*/ Schema.Record(Schema.String, /*#__PURE__*/ Schema.Record(Schema.String, Schema.Unknown))
  })),
  example: /*#__PURE__*/ opt(Schema.String),
  codes: /*#__PURE__*/ opt(/*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({
    code: Problem.CodeSchema,
    severity: Problem.Severity,
    summary: Schema.String,
    fix: /*#__PURE__*/ opt(Schema.String)
  })))
})
export type GuideResult = typeof GuideResult.Type

export const CheckParams = /*#__PURE__*/ Schema.Struct({ diagram: Input, reply })
export type CheckParams = typeof CheckParams.Type

export const CheckResult = /*#__PURE__*/ Schema.Struct({
  ok: Schema.Boolean,
  type: /*#__PURE__*/ opt(Schema.String),
  problems,
  diagram: /*#__PURE__*/ opt(Schema.Unknown),
  summary: Schema.String,
  ref
})
export type CheckResult = typeof CheckResult.Type

export const DrawParams = /*#__PURE__*/ Schema.Struct({
  diagram: Input,
  as: /*#__PURE__*/ about(
    /*#__PURE__*/ opt(/*#__PURE__*/ Schema.Literals(["png", "svg", "scene", "parts", "words"])),
    "What to draw: a png to look at (the default), svg, the scene, the parts with their boxes, or words"
  ),
  width: /*#__PURE__*/ about(/*#__PURE__*/ opt(Schema.Finite), "The room in CSS px; the diagram re-forms to fit it"),
  widths: /*#__PURE__*/ about(
    /*#__PURE__*/ opt(/*#__PURE__*/ Schema.Array(Schema.Finite)),
    "Up to six widths side by side in one image, to see how the diagram re-forms"
  ),
  look: /*#__PURE__*/ about(/*#__PURE__*/ opt(Look.override), "A look override: palette, metrics and rules"),
  scheme: /*#__PURE__*/ about(/*#__PURE__*/ opt(/*#__PURE__*/ Schema.Literals(["light", "dark"])), "light or dark")
})
export type DrawParams = typeof DrawParams.Type

const Box = /*#__PURE__*/ Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite])

export const DrawResult = /*#__PURE__*/ Schema.Struct({
  problems,
  words: Schema.String,
  png,
  svg: /*#__PURE__*/ opt(Schema.String),
  scene: /*#__PURE__*/ opt(Scene.schema),
  /** Every addressable part with its pointer, role, label and box, so a model never invents coordinates. */
  parts: /*#__PURE__*/ opt(/*#__PURE__*/ Schema.Array(
    /*#__PURE__*/ Schema.Struct({ at: Schema.String, role: Schema.String, label: Schema.String, box: Box })
  )),
  ref
})
export type DrawResult = typeof DrawResult.Type

export const EditParams = /*#__PURE__*/ Schema.Struct({
  diagram: Input,
  ops: /*#__PURE__*/ about(/*#__PURE__*/ opt(Patch.Patch), "JSON Patch: add, remove, replace; id-pointers welcome"),
  lines: /*#__PURE__*/ about(
    /*#__PURE__*/ opt(Schema.String),
    "Line-form lines: each upserts one part by its key, and -key removes one"
  ),
  reply
})
export type EditParams = typeof EditParams.Type

export const EditResult = /*#__PURE__*/ Schema.Struct({
  ok: Schema.Boolean,
  problems,
  diagram: /*#__PURE__*/ opt(Schema.Unknown),
  changes: Schema.String,
  undo: Patch.Patch,
  ref
})
export type EditResult = typeof EditResult.Type

export const DiffParams = /*#__PURE__*/ Schema.Struct({
  before: Input,
  after: Input,
  as: /*#__PURE__*/ about(
    /*#__PURE__*/ opt(/*#__PURE__*/ Schema.Literals(["words", "patch", "png"])),
    "words and the patch (the default), or a png of both side by side as well"
  )
})
export type DiffParams = typeof DiffParams.Type

export const DiffResult = /*#__PURE__*/ Schema.Struct({ problems, words: Schema.String, patch: Patch.Patch, png })
export type DiffResult = typeof DiffResult.Type

export const MovesParams = /*#__PURE__*/ Schema.Struct({
  diagram: Input,
  part: /*#__PURE__*/ about(Schema.String, "The part to drag: an id-pointer (/nodes/review) or its id")
})
export type MovesParams = typeof MovesParams.Type

export const MovesResult = /*#__PURE__*/ Schema.Struct({
  problems,
  choices: /*#__PURE__*/ Schema.Array(
    /*#__PURE__*/ Schema.Struct({ key: Schema.String, label: Schema.String, patch: Patch.Patch })
  )
})
export type MovesResult = typeof MovesResult.Type

export type Verb = "guide" | "check" | "draw" | "edit" | "diff" | "moves"

/** One sentence per verb: the MCP tool description, the CLI help and the docs table. */
export const descriptions: Readonly<Record<Verb, string>> = {
  guide: "Which diagram type fits a need (no diagram is an answer), or one type's JSON Schema, example and codes.",
  check: "Checks a diagram: problems with their fixes, the salvaged diagram and a one-line summary.",
  draw: "Draws a diagram: a PNG to look at, SVG, the scene, the parts with their boxes, or words.",
  edit: "Edits a diagram with JSON Patch or line-form lines: the new diagram, its problems and the undo.",
  diff: "Compares two diagrams of one type by key: in words, as a patch, or as a picture.",
  moves: "The states a drag of one part can reach, each with its patch."
}

/**
 * The contract.
 * @stability unstable
 */
export const Verbs = /*#__PURE__*/ RpcGroup.make(
  /*#__PURE__*/ Rpc.make("guide", { payload: GuideParams, success: GuideResult }),
  /*#__PURE__*/ Rpc.make("check", { payload: CheckParams, success: CheckResult }),
  /*#__PURE__*/ Rpc.make("draw", { payload: DrawParams, success: DrawResult }),
  /*#__PURE__*/ Rpc.make("edit", { payload: EditParams, success: EditResult }),
  /*#__PURE__*/ Rpc.make("diff", { payload: DiffParams, success: DiffResult }),
  /*#__PURE__*/ Rpc.make("moves", { payload: MovesParams, success: MovesResult })
)
/** @stability unstable */
export type Verbs = RpcGroup.Rpcs<typeof Verbs>

/** Recent diagrams by content hash (a bounded LRU), so a call can send `{ ref }`. */
export class Refs extends /*#__PURE__*/ Context.Service<Refs, {
  readonly put: (input: { readonly type: string; readonly model: unknown }) => string
  readonly get: (ref: string) => { readonly type: string; readonly model: unknown } | undefined
}>()("effect-diagram/Agent/Refs") {}

/** Refs in memory, the least recently used dropped past `capacity` (default 64). */
export const refs = (options?: { readonly capacity?: number | undefined }): Layer.Layer<Refs> =>
  Layer.sync(Refs, () => {
    const kept = new Map<string, { readonly type: string; readonly model: unknown }>()
    const touch = (key: string, value: { readonly type: string; readonly model: unknown }) => {
      kept.delete(key)
      kept.set(key, value)
      for (const old of kept.keys()) if (kept.size > (options?.capacity ?? 64)) kept.delete(old)
      return value
    }
    return Refs.of({
      put: (input) => {
        const key = hash(json([input.type, input.model]))
        touch(key, input)
        return key
      },
      get: (key) => {
        const found = kept.get(key)
        return found === undefined ? undefined : touch(key, found)
      }
    })
  })

/** What every verb needs: refs, text metrics, fonts, a rasterizer; the types served are `Diagram.Types`. */
export type Requirements = Refs | Text.TextMetrics | Text.Fonts | Png.Rasterizer

// oxlint-disable-next-line typescript/no-explicit-any -- as `Diagram.Types`
type Served = Diagram.Any | Mermaid.Codec<any>
const typeOf = (t: Served): Diagram.Any => (Diagram.isDiagram(t) ? t : t.diagram)
const said = (code: Problem.Code, message: string, severity: Problem.Severity = "error"): Problem.Problem => ({
  code,
  severity,
  at: "",
  message
})
const problemsOf = (e: Problem.DiagramError): ReadonlyArray<Problem.Problem> =>
  e.reason._tag === "TooLarge"
    ? [said("too-large", `${e.reason.actual} ${e.reason.limit}, past the budget of ${e.reason.max}`)]
    : e.reason.problems
const encoded = (d: Diagram.Any, model: unknown): unknown => {
  const r = Schema.encodeUnknownResult(d)(model)
  return Result.isSuccess(r) ? r.success : model
}
const linesOf = (d: Diagram.Any, model: unknown): string =>
  Result.getOrElse(Lines.print(d.catalog, d.name)(encoded(d, model)), () => "")
const replyOf = (d: Diagram.Any, model: unknown, reply: Reply | undefined): unknown =>
  reply === "none" ? undefined : reply === "json" ? encoded(d, model) : linesOf(d, model)

interface Read {
  readonly diagram: Diagram.Any
  readonly model: unknown
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** A line-form header: a type's name, then nothing, a quoted title or `key=value` fields. */
const HEADER = /^([\w-]+)(?:\s*$|\s+(?:"|[A-Za-z_$][\w$-]*=))/

/** A request's diagram (its JSON form, as every reader gives it), or the problems that kept it from being read. */
const read = (input: Input): Effect.Effect<Read | ReadonlyArray<Problem.Problem>, never, Refs> =>
  Effect.gen(function*() {
    const served = yield* Diagram.Types
    const named = (name: string) => served.map(typeOf).find((d) => d.name === name)
    const unknown = (name: string) =>
      said("unsupported", `no type here is named ${name}; served: ${served.map((t) => typeOf(t).name).join(", ")}`)
    if (typeof input !== "string") {
      const given = "ref" in input ? (yield* Refs).get(input.ref) : input
      if (given === undefined) return [said("dangling-ref", "no recent diagram has that ref: send the diagram itself")]
      const diagram = named(given.type)
      return diagram === undefined ? [unknown(given.type)] : { diagram, model: given.model, problems: [] }
    }
    const word = HEADER.exec(input.trimStart().split(/\r?\n/, 1)[0] ?? "")?.[1] ?? ""
    const lines = named(word)
    const asLines = lines === undefined ? undefined : Lines.read(lines.catalog, lines.name)(input)
    if (lines !== undefined && asLines !== undefined && Result.isSuccess(asLines)) {
      return { diagram: lines, model: asLines.success, problems: [] }
    }
    // oxlint-disable-next-line typescript/no-explicit-any -- as `Diagram.Types`
    const codecs = served.filter((t): t is Mermaid.Codec<any> => !Diagram.isDiagram(t))
    const mermaid = Mermaid.read(codecs)(input)
    if (Result.isSuccess(mermaid)) {
      const diagram = named(mermaid.success.type)
      return diagram === undefined
        ? [unknown(mermaid.success.type)]
        : { diagram, model: encoded(diagram, mermaid.success.model), problems: mermaid.success.problems }
    }
    if (asLines === undefined || Result.isSuccess(asLines)) return problemsOf(mermaid.failure)
    // Both refused: a Mermaid reader that takes the first word says what the author needs, the line form after it.
    const line = said("syntax", `the line form does not read: ${asLines.failure.message}`)
    return codecs.some((c) => c.keyword === word) ? [...problemsOf(mermaid.failure), line] : [line]
  })

const isRead = (r: Read | ReadonlyArray<Problem.Problem>): r is Read => !Array.isArray(r)
const errors = (problems: ReadonlyArray<Problem.Problem>): string => {
  const [e, w] = [problems.filter(Problem.isError), problems.filter((p) => p.severity === "warning")]
  const first = e[0] ?? w[0]
  return e.length + w.length === 0
    ? "no problems"
    : `${e.length} errors, ${w.length} warnings (first: ${first?.code} at ${first?.at || "/"}: ${first?.message})`
}
const sizeOf = (d: Diagram.Any, model: unknown): string =>
  d.catalog.collections.map((c) => `${Keys.elementsOf(model, c.key).length} ${c.key}`).join(", ")

/** The patch's changes in words: each operation's own description, else what it does to which part. */
const changesOf = (d: Diagram.Any, patch: Patch.Patch): string => {
  const colls = Keys.collsOf(d.catalog)
  const part = (op: Patch.Operation) => {
    const [coll = "", id = "", ...rest] = Keys.tokens(op.path)
    const c = colls.find((k) => k.key === coll)
    const key = id === "-" && "value" in op && c !== undefined ? Keys.keysOf([op.value], c)[0] ?? id : id
    return [coll, key, ...rest].join("/")
  }
  const done = (op: Patch.Operation) => (op.op === "add" ? "added" : op.op === "remove" ? "removed" : "changed")
  return patch.length === 0 ? "no change" : patch.map((op) => op.description ?? `${done(op)} ${part(op)}`).join("; ")
}

/** Line-form edit lines as a patch against a model: each line upserts one part by its key, `-key` removes one. */
const linesPatch = (d: Diagram.Any, model: unknown, text: string): Patch.Patch | Problem.Problem => {
  const colls = Keys.collsOf(d.catalog)
  const ops: Array<Patch.Operation> = []
  for (const line of text.split(/\r?\n/).map((l) => l.trim())) {
    if (line === "" || line.startsWith("#")) continue
    if (line.startsWith("-")) {
      const [a = "", b = "", c = ""] = line.slice(1).trim().split(/\s+/)
      const keyed = b !== "->" && b !== "" ? colls.find((k) => k.key === a) : undefined
      const coll = b === "->" ? colls.find((k) => k.ends !== undefined) : keyed ?? colls.find((k) => !k.ends)
      ops.push({ op: "remove", path: Keys.pointer([coll?.key ?? "", b === "->" ? `${a}->${c}` : keyed ? b : a]) })
      continue
    }
    const r = Lines.read(d.catalog, d.name)(`${d.name}\n${line}`)
    if (Result.isFailure(r)) return said("syntax", `${line}: ${r.failure.message.replace(/^line 2: /, "")}`)
    for (const c of colls) {
      for (const e of Keys.elementsOf(r.success, c.key)) {
        const [key = "#"] = Keys.keysOf([e], c)
        const known = !key.startsWith("#") && Keys.indexOf(colls, model, c.key, key) >= 0
        ops.push(
          known
            ? { op: "replace", path: Keys.pointer([c.key, key]), value: Keys.toJson(e) }
            : { op: "add", path: Keys.pointer([c.key, "-"]), value: Keys.toJson(e) }
        )
      }
    }
  }
  return ops
}

/** Drawings side by side, 24 px apart, as one scene: a contact sheet, or a diff's two sides. */
const sheet = (scenes: ReadonlyArray<Scene.Scene>): Scene.Scene => {
  const [first] = scenes
  if (first === undefined || scenes.length === 1) return first ?? Scene.empty(0, 0)
  const marks: Array<Scene.Mark> = []
  let x = 0
  scenes.forEach((s, i) => {
    for (const m of s.marks) {
      const [a, b, c, d, e, f] = m.transform ?? [1, 0, 0, 1, 0, 0]
      marks.push({ ...m, id: `${i}-${m.id}`, transform: [a, b, c, d, e + x, f] })
    }
    x += s.width + 24
  })
  const palette = Object.assign({}, ...scenes.map((s) => s.palette))
  return { ...first, width: x - 24, height: Math.max(...scenes.map((s) => s.height)), marks, palette }
}

/** The scene as a PNG, or the problem that kept it from one. */
const pngOf = (scene: Scene.Scene, scheme: "light" | "dark" | undefined, look: Look.Look | undefined) =>
  Effect.match(Png.write(scene, { scheme, look }), {
    onFailure: (e) => ({ problem: said("unsupported", `no PNG: ${e.reason}`, "warning") }),
    onSuccess: (bytes) => ({ png: bytes })
  })

// dprint-ignore: English glue words ignored when ranking types by a need
const STOP = /*#__PURE__*/ new Set([
  "the", "and", "for", "with", "that", "from", "this", "into", "its", "are", "not", "one", "two", "how", "what", "who",
  "can", "all", "has", "have", "our", "your", "their", "they", "them", "than", "then", "also", "only", "more", "most",
  "other", "some", "any", "but", "about", "each"
])

export const guide = (params: GuideParams): Effect.Effect<GuideResult> =>
  Effect.gen(function*() {
    const all = (yield* Diagram.Types).map(typeOf)
    const types = all.map((d) => ({ type: d.name, use: d.guide.use, avoid: d.guide.avoid }))
    const d = all.find((t) => t.name === params.type)
    if (params.type !== undefined) {
      return d === undefined
        ? { types, advice: `No type here is named ${params.type}: pick one of these.` }
        : {
          advice: instructions,
          schema: Diagram.toJsonSchema(d),
          example: linesOf(d, d.guide.example),
          codes: [...Problem.codes, ...d.codes]
        }
    }
    if (params.need === undefined) return { types, advice: instructions }
    const words = (s: string) => new Set((s.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w)))
    const df = new Map<string, number>()
    for (const t of types) for (const w of words(t.use)) df.set(w, (df.get(w) ?? 0) + 1)
    const idf = (w: string) => Math.log((types.length + 1) / (df.get(w) ?? 1))
    const need = words(params.need)
    const sum = (ws: ReadonlySet<string>) => [...ws].reduce((s, w) => s + (need.has(w) ? idf(w) : 0), 0)
    const score = (t: (typeof types)[number]) =>
      sum(words(t.use)) - sum(words(t.avoid)) + (need.has(t.type.toLowerCase()) ? 3 * Math.log(types.length + 1) : 0)
    const ranked = types.map((t) => ({ t, s: score(t) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)
    const best = ranked[0]?.t
    return best === undefined
      ? { types, advice: "No type fits these words: no diagram is an answer, and prose or a table may say it better." }
      : { types: ranked.slice(0, 3).map((x) => x.t), advice: `${best.type} fits best: ${best.use}` }
  })

export const check = (params: CheckParams): Effect.Effect<CheckResult, never, Refs> =>
  Effect.gen(function*() {
    const r = yield* read(params.diagram)
    if (!isRead(r)) return { ok: false, problems: r, summary: errors(r), ref: "" }
    const problems = [...r.problems, ...Diagram.problems(r.diagram)(r.model)]
    const { model } = Diagram.salvage(r.diagram)(r.model)
    return {
      ok: !problems.some(Problem.isError),
      type: r.diagram.name,
      problems,
      diagram: replyOf(r.diagram, model, params.reply),
      summary: `${r.diagram.name}, ${sizeOf(r.diagram, encoded(r.diagram, model))}: ${errors(problems)}`,
      ref: (yield* Refs).put({ type: r.diagram.name, model: encoded(r.diagram, r.model) })
    }
  })

export const draw = (params: DrawParams): Effect.Effect<DrawResult, never, Requirements> =>
  Effect.gen(function*() {
    const r = yield* read(params.diagram)
    if (!isRead(r)) return { problems: r, words: errors(r), ref: "" }
    const ref = (yield* Refs).put({ type: r.diagram.name, model: encoded(r.diagram, r.model) })
    const look = params.look === undefined ? undefined : Look.merge(Look.standard, params.look)
    const widths = params.widths?.slice(0, 6) ?? [params.width]
    const drawn = yield* Effect.forEach(widths, (width) => Diagram.drawUnknown(r.diagram)(r.model, { width, look }), {
      concurrency: 1
    })
    const scene = drawn[0]?.scene ?? Scene.empty(0, 0)
    // A served type whose drawing says nothing is described from its catalog.
    const words = scene.description || Diagram.describe(r.diagram)(Diagram.salvage(r.diagram)(r.model).model)
    const result = { problems: [...r.problems, ...(drawn[0]?.problems ?? [])], words, ref }
    const as = params.as ?? "png"
    if (as === "words") return result
    if (as === "scene") return { ...result, scene }
    if (as === "parts") {
      const parts = Scene.parts(scene).map((p) => {
        const cut = p.part.indexOf("/")
        const box: readonly [number, number, number, number] = [p.box.x, p.box.y, p.box.width, p.box.height]
        return { at: Keys.pointer([p.part.slice(0, cut), p.part.slice(cut + 1)]), role: p.role, label: p.label, box }
      })
      return { ...result, parts }
    }
    const whole = sheet(drawn.map((d) => d.scene))
    if (as === "svg") {
      const svg = yield* Effect.result(Svg.writeWithFonts(whole, { scheme: params.scheme ?? "light" }))
      return Result.isSuccess(svg)
        ? { ...result, svg: svg.success }
        : { ...result, problems: [...result.problems, said("unsupported", `no SVG: ${svg.failure.reason}`, "warning")] }
    }
    const out = yield* pngOf(whole, params.scheme, look)
    return "png" in out ? { ...result, png: out.png } : { ...result, problems: [...result.problems, out.problem] }
  })

export const edit = (params: EditParams): Effect.Effect<EditResult, never, Refs> =>
  Effect.gen(function*() {
    const r = yield* read(params.diagram)
    const refused = (problems: ReadonlyArray<Problem.Problem>) => ({
      ok: false,
      problems,
      changes: `nothing changed: ${errors(problems)}`,
      undo: []
    })
    if (!isRead(r)) return { ...refused(r), ref: "" }
    const refs = yield* Refs
    const ops = params.ops ?? linesPatch(r.diagram, r.model, params.lines ?? "")
    const next = "code" in ops
      ? Result.fail([ops])
      : Result.mapError(Patch.applyUnknown(r.diagram)(r.model, ops), problemsOf)
    if ("code" in ops || Result.isFailure(next)) {
      const model = Diagram.salvage(r.diagram)(r.model).model
      return {
        ...refused([...r.problems, ...(Result.isFailure(next) ? next.failure : [])]),
        diagram: replyOf(r.diagram, model, params.reply),
        ref: refs.put({ type: r.diagram.name, model: encoded(r.diagram, r.model) })
      }
    }
    return {
      ok: true,
      problems: [...r.problems, ...Diagram.problems(r.diagram)(encoded(r.diagram, next.success))],
      diagram: replyOf(r.diagram, next.success, params.reply),
      changes: changesOf(r.diagram, ops),
      undo: Patch.invert(r.diagram)(r.model, ops),
      ref: refs.put({ type: r.diagram.name, model: encoded(r.diagram, next.success) })
    }
  })

export const diff = (params: DiffParams): Effect.Effect<DiffResult, never, Requirements> =>
  Effect.gen(function*() {
    const [a, b] = [yield* read(params.before), yield* read(params.after)]
    if (!isRead(a) || !isRead(b)) {
      const problems = [...(isRead(a) ? [] : a), ...(isRead(b) ? [] : b)]
      return { problems, words: errors(problems), patch: [] }
    }
    if (a.diagram !== b.diagram) {
      const p = said("wrong-value", `before is a ${a.diagram.name} and after a ${b.diagram.name}: diff takes one type`)
      return { problems: [p], words: p.message, patch: [] }
    }
    const [x, y] = [Diagram.salvage(a.diagram)(a.model).model, Diagram.salvage(b.diagram)(b.model).model]
    const patch = Patch.diff(a.diagram)(x, y)
    const result = { problems: [...a.problems, ...b.problems], words: changesOf(a.diagram, patch), patch }
    if (params.as !== "png") return result
    const sides = yield* Effect.forEach([x, y], (m) => Diagram.draw(a.diagram)(m), { concurrency: 1 })
    const out = yield* pngOf(sheet(sides.map((s) => s.scene)), undefined, undefined)
    return "png" in out ? { ...result, png: out.png } : { ...result, problems: [...result.problems, out.problem] }
  })

/** A press at a part's centre, as the board tests whether a part moves. */
const CENTRE = { u: 0.5, v: 0.5, end: undefined }
const ENDS = [{ u: 0, v: 0, end: "from" }, { u: 0, v: 0, end: "to" }] as const

export const moves = (params: MovesParams): Effect.Effect<MovesResult, never, Refs | Text.TextMetrics> =>
  Effect.gen(function*() {
    const r = yield* read(params.diagram)
    if (!isRead(r)) return { problems: r, choices: [] }
    const { model, problems } = Diagram.salvage(r.diagram)(r.model)
    const { scene } = yield* Diagram.draw(r.diagram)(model)
    const keys = Scene.parts(scene).map((p) => p.part)
    const key = params.part.startsWith("/")
      ? Option.getOrUndefined(Option.map(Part.fromPointer(r.diagram)(model, params.part), Part.key))
      : keys.find((k) => k === params.part || k.slice(k.indexOf("/") + 1) === params.part)
    const found = [...r.problems, ...problems]
    if (key === undefined || !keys.includes(key)) {
      return { problems: [...found, said("dangling-ref", `no part here is ${params.part}`)], choices: [] }
    }
    // A line is pressed at each end, as the board grabs it there (each end's states name it: `end:from:nodes/b`);
    // any other part at its centre. The engine's spec for each press (the type's drags over the generated ones).
    const ref = Option.getOrElse(Part.fromKey(key), () => ({ collection: "", id: key }))
    const choices = new Map<string, MovesResult["choices"][number]>()
    for (const press of Gen.hasEnds(r.diagram.catalog, ref.collection) ? ENDS : [CENTRE]) {
      const grab = Engine.grabAt(r.diagram, scene, ref, Core.grabIn(scene, key, press) ?? { x: 0, y: 0 })
      for (const c of Core.reach(Engine.specFor(r.diagram, undefined, grab)(model, scene, key))) {
        if (!choices.has(c.key)) choices.set(c.key, { key: c.key, label: c.label, patch: c.patch })
      }
    }
    return { problems: found, choices: [...choices.values()] }
  })

/**
 * The handlers of `Verbs`, for RpcServer and RpcTest.
 * @stability unstable
 */
export const handlers: Layer.Layer<Rpc.ToHandler<Verbs>, never, Requirements> = /*#__PURE__*/ Verbs.toLayer({
  guide,
  check,
  draw,
  edit,
  diff,
  moves
})

/** @stability unstable */
export type VerbTool<Name extends Verb, Success> = Tool.Dynamic<Name, {
  readonly parameters: JsonSchema.JsonSchema
  readonly success: Schema.Codec<Success, unknown>
  readonly failure: typeof Schema.Never
  readonly failureMode: "return"
}>

/** @stability unstable */
export type Tools = {
  readonly guide: VerbTool<"guide", GuideResult>
  readonly check: VerbTool<"check", CheckResult>
  readonly draw: VerbTool<"draw", DrawResult>
  readonly edit: VerbTool<"edit", EditResult>
  readonly diff: VerbTool<"diff", DiffResult>
  readonly moves: VerbTool<"moves", MovesResult>
}

const tool = <const Name extends Verb, S>(name: Name, params: Schema.Top, success: Schema.Codec<S, unknown>) => {
  const doc = Schema.toJsonSchemaDocument(params)
  const parameters: JsonSchema.JsonSchema = Object.keys(doc.definitions).length === 0
    ? doc.schema
    : { ...doc.schema, $defs: doc.definitions }
  return Tool.dynamic(name, { description: descriptions[name], parameters, success, failureMode: "return" })
}

/**
 * The verbs as a Toolkit, derived from `Verbs`: what MCP serves and any LanguageModel can call.
 * @stability unstable
 */
export const toolkit: Toolkit.Toolkit<Tools> = /*#__PURE__*/ Toolkit.make(
  /*#__PURE__*/ tool("guide", GuideParams, GuideResult),
  /*#__PURE__*/ tool("check", CheckParams, CheckResult),
  /*#__PURE__*/ tool("draw", DrawParams, DrawResult),
  /*#__PURE__*/ tool("edit", EditParams, EditResult),
  /*#__PURE__*/ tool("diff", DiffParams, DiffResult),
  /*#__PURE__*/ tool("moves", MovesParams, MovesResult)
)

/** A tool's arguments through the verb's Schema; arguments it refuses are a problem in the verb's own answer. */
const through = <P, A, R>(
  schema: Schema.Codec<P, unknown>,
  verb: (params: P) => Effect.Effect<A, never, R>,
  refused: (problem: Problem.Problem) => A
) =>
(input: unknown): Effect.Effect<A, never, R> =>
  Effect.flatMap(
    Effect.result(Schema.decodeUnknownEffect(Schema.toCodecJson(schema))(input)),
    (r) => (Result.isSuccess(r) ? verb(r.success) : Effect.succeed(refused(said("wrong-value", r.failure.message))))
  )

/**
 * The Toolkit's handlers: each tool runs its verb in the context the layer is built in (the host's types, fonts and
 * rasterizer), since a tool's handler has no requirements of its own.
 * @stability unstable
 */
export const toolkitLayer: Layer.Layer<Tool.HandlersFor<Tools>, never, Requirements> = /*#__PURE__*/ toolkit.toLayer(
  /*#__PURE__*/ Effect.map(/*#__PURE__*/ Effect.context<Requirements>(), (context) => {
    const run = <P, A>(
      schema: Schema.Codec<P, unknown>,
      verb: (params: P) => Effect.Effect<A, never, Requirements>,
      refused: (problem: Problem.Problem) => A
    ) =>
    (input: unknown) => Effect.provideContext(through(schema, verb, refused)(input), context)
    return {
      guide: run(GuideParams, guide, (p) => ({ advice: p.message })),
      check: run(CheckParams, check, (p) => ({ ok: false, problems: [p], summary: p.message, ref: "" })),
      draw: run(DrawParams, draw, (p) => ({ problems: [p], words: p.message, ref: "" })),
      edit: run(EditParams, edit, (p) => ({ ok: false, problems: [p], changes: p.message, undo: [], ref: "" })),
      diff: run(DiffParams, diff, (p) => ({ problems: [p], words: p.message, patch: [] })),
      moves: run(MovesParams, moves, (p) => ({ problems: [p], choices: [] }))
    }
  })
)

/** MCP options. Default verbs: guide, check, draw, edit. */
export interface McpOptions {
  readonly name?: string | undefined
  readonly version?: string | undefined
  readonly verbs?: ReadonlyArray<Verb> | undefined
}

/** An answer with a PNG as an image the model can look at, and the rest as JSON text (through its JSON codec). */
const pictured = <A extends { readonly png?: Uint8Array | undefined }>(schema: Schema.Codec<A, unknown>) => {
  const encode = Schema.encodeSync(Schema.toCodecJson(schema))
  return (result: A) => {
    const encoded = encode(result)
    const shown = Keys.isRec(encoded) ? Object.entries(encoded).filter(([k]) => k !== "png") : []
    const rest = { type: "text" as const, text: json(Object.fromEntries(shown)) }
    return result.png === undefined
      ? [rest]
      : [{ type: "image" as const, data: result.png, mimeType: "image/png" }, rest]
  }
}

const registrations = (options: McpOptions | undefined) => {
  const one = {
    guide: McpServer.toolkit(Toolkit.make(toolkit.tools.guide)),
    check: McpServer.toolkit(Toolkit.make(toolkit.tools.check)),
    draw: McpServer.toolkit(Toolkit.make(toolkit.tools.draw), { content: { draw: pictured(DrawResult) } }),
    edit: McpServer.toolkit(Toolkit.make(toolkit.tools.edit)),
    diff: McpServer.toolkit(Toolkit.make(toolkit.tools.diff), { content: { diff: pictured(DiffResult) } }),
    moves: McpServer.toolkit(Toolkit.make(toolkit.tools.moves))
  }
  const verbs = options?.verbs ?? ["guide", "check", "draw", "edit"]
  const chosen = verbs.map((v) => one[v])
  return Layer.provide(Layer.mergeAll(Layer.empty, ...chosen), toolkitLayer)
}

const PROTOCOLS = [
  McpProtocol.v2025_11_25,
  McpProtocol.v2025_06_18,
  McpProtocol.v2025_03_26,
  McpProtocol.v2024_11_05
] as const

/**
 * The MCP server over stdio (`effect-diagram mcp`).
 * @stability unstable
 */
export const mcpStdio = (options?: McpOptions): Layer.Layer<never, never, Stdio.Stdio | Requirements> =>
  Layer.orDie(McpServer.layerStdio({
    name: options?.name ?? "effect-diagram",
    version: options?.version ?? "1.0.0",
    instructions,
    protocols: PROTOCOLS,
    registrations: registrations(options)
  }))

/**
 * The MCP server on an HttpRouter (a docs site's `/mcp`, so a visitor's agent can add it by URL).
 * @stability unstable
 */
export const mcpHttp = (
  options?: McpOptions & { readonly path?: string | undefined }
): Layer.Layer<never, never, HttpRouter.HttpRouter | Requirements> =>
  Layer.orDie(McpServer.layerHttp({
    name: options?.name ?? "effect-diagram",
    version: options?.version ?? "1.0.0",
    instructions,
    path: options?.path === undefined ? "/mcp" : `/${options.path.replace(/^\/+/, "")}`,
    protocols: PROTOCOLS,
    registrations: registrations(options)
  }))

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

/**
 * An Agent Skill generated from the Schemas: the loop to follow and one page per type.
 * @stability unstable
 */
export const skill = (types: ReadonlyArray<Diagram.Any>): Skill.Skill => {
  const pretty = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))
  return Skill.make({
    frontmatter: {
      name: "effect-diagram",
      description: "Draw, check and edit diagrams (flowcharts, sequences, charts, maps) as data with effect-diagram."
    },
    instructions: [instructions, "", ...types.map((d) => `- ${d.name}: ${d.guide.use} See types/${d.name}.md.`)].join(
      "\n"
    ),
    files: Object.fromEntries(types.map((d) => [
      `types/${d.name}.md`,
      [
        `# ${d.name}`,
        "",
        `Use: ${d.guide.use}`,
        "",
        `Avoid: ${d.guide.avoid}`,
        "",
        "Example, in the line form:",
        "",
        "```",
        linesOf(d, d.guide.example).trimEnd(),
        "```",
        "",
        "JSON Schema:",
        "",
        "```json",
        pretty(Diagram.toJsonSchema(d)),
        "```",
        ""
      ].join("\n")
    ]))
  })
}
