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
 * branded `RefId` (`ref`), so the next call can send `{ "ref": "..." }` instead of the whole diagram.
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
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as HttpRouter from "effect/http/HttpRouter"
import type * as JsonSchema from "effect/JsonSchema"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Random from "effect/Random"
import * as Result from "effect/Result"
import * as Rpc from "effect/rpc/Rpc"
import * as RpcGroup from "effect/rpc/RpcGroup"
import * as Schema from "effect/Schema"
import type * as Stdio from "effect/Stdio"
import * as Diagram from "./Diagram.ts"
import * as Digest from "./Digest.ts"
import * as Catalog from "./internal/drag/catalog/generate.ts"
import * as Engine from "./internal/drag/engine.ts"
import * as Memory from "./internal/drag/memory.ts"
import * as Nodes from "./internal/drag/nodes.ts"
import * as Lines from "./internal/formats/lines.ts"
import * as Keys from "./internal/model/keys.ts"
import * as PlainPatch from "./internal/model/patch.ts"
import { problem } from "./internal/model/problem.ts"
import * as Run from "./internal/run/run.ts"
import * as Served from "./internal/run/served.ts"
import * as Kernel from "./Kernel.ts"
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
const JsonString = /*#__PURE__*/ Schema.fromJsonString(Schema.Unknown)
const PrettyJson = /*#__PURE__*/ Schema.fromJsonString(Schema.Unknown, { space: 2 })
const readJson = /*#__PURE__*/ Schema.decodeUnknownResult(JsonString)
const writeJson = /*#__PURE__*/ Schema.encodeUnknownResult(JsonString)
const prettyJson = /*#__PURE__*/ Schema.encodeUnknownResult(PrettyJson)
const about = <S extends Schema.Top>(schema: S, description: string): S["Rebuild"] => schema.annotate({ description })
const field = <S extends Schema.Top>(schema: S, description: string) => about(opt(schema), description)

/** A branded reference id for a recently read or edited diagram stored in `Refs`. */
export const RefId = /*#__PURE__*/ Schema.String.pipe(/*#__PURE__*/ Schema.brand("RefId"))
export type RefId = typeof RefId.Type

const ref = /*#__PURE__*/ about(Schema.String, "Send {ref} instead of the whole diagram next time").pipe(
  /*#__PURE__*/ Schema.brand("RefId")
)

/** A diagram in a request: a model with its type, Mermaid or line-form text (told apart by the first line), or a ref. */
export const Input = /*#__PURE__*/ about(
  /*#__PURE__*/ Schema.Union([
    /*#__PURE__*/ Schema.Struct({ type: Schema.String, model: Schema.Unknown }),
    Schema.String,
    /*#__PURE__*/ Schema.Struct({ ref: RefId })
  ]),
  "The diagram: {type, model}, Mermaid or line-form text, or {ref} from an earlier answer"
)
export type Input = typeof Input.Type

/** How an answer carries the diagram back. */
export const Reply = /*#__PURE__*/ Schema.Literals(["lines", "json", "none"])
const reply = /*#__PURE__*/ field(
  Reply,
  "How the answer carries the diagram: lines (the line form, the default), json, or none"
)
export type Reply = typeof Reply.Type

const problems = /*#__PURE__*/ Schema.Array(Problem.Problem)
const png = /*#__PURE__*/ opt(Schema.Uint8Array)
const optStr = /*#__PURE__*/ opt(Schema.String)
const optRef = /*#__PURE__*/ opt(ref)

export const GuideParams = /*#__PURE__*/ Schema.Struct({
  type: /*#__PURE__*/ field(Schema.String, "A type's name: its JSON Schema, example and codes"),
  need: /*#__PURE__*/ field(Schema.String, "What the picture must show, in words: which type fits")
})
export type GuideParams = typeof GuideParams.Type

const GuideTypes = /*#__PURE__*/ Schema.Array(
  /*#__PURE__*/ Schema.Struct({ type: Schema.String, use: Schema.String, avoid: Schema.String })
)
const GuideSchema = /*#__PURE__*/ Schema.Struct({
  dialect: /*#__PURE__*/ Schema.Literal("draft-2020-12"),
  schema: /*#__PURE__*/ Schema.Record(Schema.String, Schema.Unknown),
  definitions: /*#__PURE__*/ Schema.Record(Schema.String, /*#__PURE__*/ Schema.Record(Schema.String, Schema.Unknown))
})
const GuideCodes = /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({
  code: Problem.CodeSchema,
  severity: Problem.Severity,
  summary: Schema.String,
  fix: optStr
}))

export const GuideResult = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.Struct({
    _tag: /*#__PURE__*/ Schema.Literal("Types"),
    types: GuideTypes,
    advice: Schema.String
  }),
  /*#__PURE__*/ Schema.Struct({
    _tag: /*#__PURE__*/ Schema.Literal("Type"),
    type: Schema.String,
    advice: Schema.String,
    schema: GuideSchema,
    example: Schema.String,
    codes: GuideCodes
  }),
  /*#__PURE__*/ Schema.Struct({
    _tag: /*#__PURE__*/ Schema.Literal("Refused"),
    advice: Schema.String
  })
])
export type GuideResult = typeof GuideResult.Type

export const CheckParams = /*#__PURE__*/ Schema.Struct({ diagram: Input, reply })
export type CheckParams = typeof CheckParams.Type

const checkVariant = <const Ok extends boolean, T extends Schema.Top, R extends Schema.Top>(ok: Ok, type: T, r: R) =>
  Schema.Struct({
    ok: Schema.Literal(ok),
    type,
    problems,
    diagram: opt(Schema.Unknown),
    summary: Schema.String,
    ref: r
  })

export const CheckResult = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ checkVariant(true, Schema.String, ref),
  /*#__PURE__*/ checkVariant(false, optStr, optRef)
])
export type CheckResult = typeof CheckResult.Type

export const DrawParams = /*#__PURE__*/ Schema.Struct({
  diagram: Input,
  as: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Literals(["png", "svg", "scene", "parts", "words"]),
    "What to draw: a png to look at (the default), svg, the scene, the parts with their boxes, or words"
  ),
  width: /*#__PURE__*/ field(Schema.Finite, "The room in CSS px; the diagram re-forms to fit it"),
  widths: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Array(Schema.Finite),
    "Up to six widths side by side in one image, to see how the diagram re-forms"
  ),
  look: /*#__PURE__*/ field(Look.override, "A look override: palette, metrics and rules"),
  scheme: /*#__PURE__*/ field(/*#__PURE__*/ Schema.Literals(["light", "dark"]), "light or dark")
})
export type DrawParams = typeof DrawParams.Type

const Box = /*#__PURE__*/ Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite])
const DrawParts = /*#__PURE__*/ Schema.Array(
  /*#__PURE__*/ Schema.Struct({ at: Schema.String, role: Schema.String, label: Schema.String, box: Box })
)
const drawVariant = <const T extends string, F extends Schema.Struct.Fields>(tag: T, extra: F) =>
  Schema.Struct({ _tag: Schema.Literal(tag), problems, words: Schema.String, ref, ...extra })
const DrawPngMeta = /*#__PURE__*/ drawVariant("Png", {})

export const DrawResult = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ drawVariant("Png", { png: Schema.Uint8Array }),
  /*#__PURE__*/ drawVariant("Svg", { svg: Schema.String }),
  /*#__PURE__*/ drawVariant("Scene", { scene: Scene.schema }),
  /*#__PURE__*/ drawVariant("Parts", { parts: DrawParts }),
  /*#__PURE__*/ drawVariant("Words", {}),
  /*#__PURE__*/ Schema.Struct({
    _tag: /*#__PURE__*/ Schema.Literal("Refused"),
    problems,
    words: Schema.String,
    ref: optRef
  })
])
export type DrawResult = typeof DrawResult.Type

export const EditParams = /*#__PURE__*/ Schema.Struct({
  diagram: Input,
  ops: /*#__PURE__*/ field(Patch.Patch, "JSON Patch: add, remove, replace; id-pointers welcome"),
  lines: /*#__PURE__*/ field(Schema.String, "Line-form lines: each upserts one part by its key, and -key removes one"),
  reply
})
export type EditParams = typeof EditParams.Type

const editVariant = <const Ok extends boolean, U extends Schema.Top, R extends Schema.Top>(ok: Ok, undo: U, r: R) =>
  Schema.Struct({
    ok: Schema.Literal(ok),
    problems,
    diagram: opt(Schema.Unknown),
    changes: Schema.String,
    undo,
    ref: r
  })

export const EditResult = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ editVariant(true, Patch.Patch, ref),
  /*#__PURE__*/ editVariant(false, /*#__PURE__*/ Schema.Tuple([]), optRef)
])
export type EditResult = typeof EditResult.Type

export const DiffParams = /*#__PURE__*/ Schema.Struct({
  before: Input,
  after: Input,
  as: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Literals(["words", "patch", "png"]),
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

/** Recent diagrams by salted content digest (a bounded LRU with optional TTL), so a call can send `{ ref }`. */
export class Refs extends /*#__PURE__*/ Context.Service<Refs, {
  readonly put: (input: { readonly type: string; readonly model: unknown }) => RefId
  readonly get: (ref: string) => { readonly type: string; readonly model: unknown } | undefined
}>()("effect-diagram/Agent/Refs") {}

const makeRefId = /*#__PURE__*/ Schema.decodeSync(RefId)
const refHash = (payload: string): RefId =>
  makeRefId(Digest.of(payload, 0x811c9dc5) + Digest.of(payload, 0x9e3779b9) + Digest.ofLong(payload))

/** Options for the in-memory `Refs` store: bounded LRU `capacity` (>= 1, default 64), optional `ttlMs` and `nonce`. */
export interface RefsOptions {
  readonly capacity?: number | undefined
  readonly ttlMs?: number | undefined
  readonly nonce?: string | undefined
}

let storeSeq = 0

/** Refs in memory, the least recently used dropped past `capacity` (default 64, clamped `>= 1`). */
export const refs = (options?: RefsOptions): Layer.Layer<Refs> =>
  Layer.effect(
    Refs,
    Effect.gen(function*() {
      const clock = yield* Clock.Clock
      const nonce = options?.nonce ?? `${++storeSeq}-${yield* Random.nextInt}-${yield* Random.nextInt}`
      const cap = options?.capacity !== undefined && Number.isFinite(options.capacity)
        ? Math.max(1, Math.floor(options.capacity))
        : 64
      const ttl = options?.ttlMs !== undefined && Number.isFinite(options.ttlMs) && options.ttlMs > 0
        ? options.ttlMs
        : undefined
      let seq = 0
      type Entry = { readonly value: { readonly type: string; readonly model: unknown }; readonly at: number }
      const kept = new Map<string, Entry>()
      const expired = (entry: Entry, now: number) => ttl !== undefined && now - entry.at > ttl
      const touch = (key: string, value: { readonly type: string; readonly model: unknown }, now: number) => {
        kept.delete(key)
        kept.set(key, { value, at: now })
        if (kept.size > cap && ttl !== undefined) {
          for (const [k, e] of kept) if (expired(e, now)) kept.delete(k)
        }
        for (const old of kept.keys()) if (kept.size > cap) kept.delete(old)
        return value
      }
      return Refs.of({
        put: (input) => {
          const serialized = writeJson([input.type, input.model])
          const payload = Result.isSuccess(serialized)
            ? `${nonce}\0${serialized.success}`
            : `${nonce}\0unencodable\0${++seq}\0${input.type}`
          const key = refHash(payload)
          touch(key, input, clock.currentTimeMillisUnsafe())
          return key
        },
        get: (key) => {
          const found = kept.get(key)
          if (found === undefined) return undefined
          const now = clock.currentTimeMillisUnsafe()
          if (expired(found, now)) {
            kept.delete(key)
            return undefined
          }
          return touch(key, found.value, now)
        }
      })
    })
  )

/** What every verb needs: refs, text metrics, fonts, a rasterizer; the types served are `Diagram.Types`. */
export type Requirements = Refs | Text.TextMetrics | Text.Fonts | Png.Rasterizer

const said = (code: Problem.Code, message: string, severity: Problem.Severity = "error"): Problem.Problem =>
  problem(code, "", message, { severity })
const tooLargeProblem = (actual: number, max: number, limit: string): Problem.Problem =>
  said("too-large", `${actual} ${limit}, past the budget of ${max}`)
const problemsOf = (e: Problem.DiagramError): ReadonlyArray<Problem.Problem> =>
  e.reason._tag === "TooLarge"
    ? [tooLargeProblem(e.reason.actual, e.reason.max, e.reason.limit)]
    : e.reason.problems
const encoded = (d: Diagram.Any, model: unknown): unknown => {
  const r = Schema.encodeUnknownResult(d)(model)
  return Result.isSuccess(r) ? r.success : model
}
const linesOf = (d: Diagram.Any, model: unknown): string =>
  Result.getOrElse(Lines.print(d.catalog, d.name)(encoded(d, model)), () => "")
const replyField = (d: Diagram.Any, model: unknown, reply: Reply | undefined): { readonly diagram?: unknown } =>
  reply === "none" ? {} : { diagram: reply === "json" ? encoded(d, model) : linesOf(d, model) }
const putRef = (d: Diagram.Any, model: unknown): Effect.Effect<RefId, never, Refs> =>
  Refs.useSync((r) => r.put({ type: d.name, model: encoded(d, model) }))

const dedupeProblems = (list: ReadonlyArray<Problem.Problem>): ReadonlyArray<Problem.Problem> => {
  const seen = new Set<string>()
  const out: Array<Problem.Problem> = []
  for (const p of list) {
    const key = `${p.code}\0${p.severity}\0${p.at}\0${p.message}`
    if (!seen.has(key)) {
      seen.add(key)
      out.push(p)
    }
  }
  return out
}

interface Read {
  readonly diagram: Diagram.Any
  readonly model: unknown
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly budget: Kernel.Limits
}

/** A request's diagram (its JSON form, as every reader gives it), or the problems that kept it from being read. */
const read = (input: Input): Effect.Effect<Read | ReadonlyArray<Problem.Problem>, never, Refs> =>
  Effect.gen(function*() {
    const [served, budget] = [yield* Diagram.Types, yield* Kernel.Budget]
    const named = (name: string) => served.map(Served.typeOf).find((d) => d.name === name)
    const unknown = (name: string) =>
      said(
        "unsupported",
        `no type here is named ${name}; served: ${served.map((t) => Served.typeOf(t).name).join(", ")}`
      )
    if (typeof input !== "string") {
      const given = "ref" in input ? (yield* Refs).get(input.ref) : input
      if (given === undefined) return [said("dangling-ref", "no recent diagram has that ref: send the diagram itself")]
      const diagram = named(given.type)
      return diagram === undefined ? [unknown(given.type)] : { diagram, model: given.model, problems: [], budget }
    }
    const { maxSource } = Run.limits(budget)
    if (input.length > maxSource) return [tooLargeProblem(input.length, maxSource, "source")]
    const word = Lines.headerName(input) ?? ""
    const lines = word === "" ? undefined : named(word)
    const asLines = lines === undefined ? undefined : Lines.read(lines.catalog, lines.name, { maxSource })(input)
    if (lines !== undefined && asLines !== undefined && Result.isSuccess(asLines)) {
      return { diagram: lines, model: asLines.success, problems: [], budget }
    }
    const codecs = served.filter(Served.isCodec)
    const mermaid = Mermaid.read(codecs)(input, { budget })
    if (Result.isSuccess(mermaid)) {
      const diagram = named(mermaid.success.type)
      return diagram === undefined
        ? [unknown(mermaid.success.type)]
        : { diagram, model: encoded(diagram, mermaid.success.model), problems: mermaid.success.problems, budget }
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
  const colls = d.collections
  const part = (op: Patch.Operation) => {
    const [coll = "", id = "", ...rest] = Keys.tokens(op.path)
    const c = colls.find((k) => k.key === coll)
    const key = id === "-" && "value" in op && c !== undefined ? Keys.keysOf([op.value], c)[0] ?? id : id
    return [coll, key, ...rest].join("/")
  }
  const done = (op: Patch.Operation) => (op.op === "add" ? "added" : op.op === "remove" ? "removed" : "changed")
  return patch.length === 0 ? "no change" : patch.map((op) => op.description ?? `${done(op)} ${part(op)}`).join("; ")
}

const unquote = (tok: string): string => {
  if (!tok.startsWith("\"")) return tok
  const r = readJson(tok)
  return Result.isSuccess(r) && typeof r.success === "string" ? r.success : tok
}

const removeOp = (colls: ReadonlyArray<Keys.Coll>, line: string): Patch.Operation => {
  const [rawA = "", rawB = "", rawC = "", rawD = ""] = Lines.tokenize(line.slice(1).trim())
  const keyed = !rawA.startsWith("\"") && rawB !== "->" && rawB !== ""
    ? colls.find((k) => k.key === rawA)
    : undefined
  if (keyed?.ends !== undefined && rawC === "->") {
    return { op: "remove", path: Keys.pointer([keyed.key, `${unquote(rawB)}->${unquote(rawD)}`]) }
  }
  const coll = rawB === "->" ? colls.find((k) => k.ends !== undefined) : keyed ?? colls.find((k) => !k.ends)
  const target = rawB === "->" ? `${unquote(rawA)}->${unquote(rawC)}` : keyed ? unquote(rawB) : unquote(rawA)
  return { op: "remove", path: Keys.pointer([coll?.key ?? "", target]) }
}

/** Line-form edit lines as a patch against an evolving model: each line upserts by key, `-key` removes one. */
const linesPatch = (d: Diagram.Any, model: unknown, text: string, maxSource: number): Patch.Patch | Problem.Problem => {
  if (text.length > maxSource) return tooLargeProblem(text.length, maxSource, "source")
  const colls = d.collections
  const ops: Array<Patch.Operation> = []
  let current: unknown = model
  const push = (op: Patch.Operation) => {
    ops.push(op)
    const applied = PlainPatch.apply(colls, current, [op])
    if ("doc" in applied) current = applied.doc
  }
  for (const line of text.split(/\r\n?|\n/).map((l) => l.trim())) {
    if (line === "" || line.startsWith("#")) continue
    if (line.startsWith("-")) {
      push(removeOp(colls, line))
      continue
    }
    const r = Lines.read(d.catalog, d.name, { maxSource: maxSource + d.name.length + 1 })(`${d.name}\n${line}`)
    if (Result.isFailure(r)) return said("syntax", `${line}: ${r.failure.message.replace(/^line 2: /, "")}`)
    for (const c of colls) {
      for (const e of Keys.elementsOf(r.success, c.key)) {
        if (Keys.isRec(current) && !Object.hasOwn(current, c.key)) {
          push({ op: "add", path: Keys.pointer([c.key]), value: [] })
        }
        const [key = "#"] = Keys.keysOf([e], c)
        const known = !key.startsWith("#") && Keys.indexOf(colls, current, c.key, key) >= 0
        push({
          op: known ? "replace" : "add",
          path: Keys.pointer([c.key, known ? key : "-"]),
          value: Keys.toJson(e)
        })
      }
    }
  }
  return ops
}

type PaletteToken = Scene.Scene["palette"][string]
const sameToken = (a: PaletteToken | undefined, b: PaletteToken): boolean =>
  a !== undefined && a.light === b.light && a.dark === b.dark

const remapPaint = (paint: Scene.Paint | undefined, rename: ReadonlyMap<string, string>): Scene.Paint | undefined => {
  if (paint === undefined || rename.size === 0) return paint
  const fill = paint.fill !== undefined ? rename.get(paint.fill) ?? paint.fill : undefined
  const stroke = paint.stroke !== undefined ? rename.get(paint.stroke) ?? paint.stroke : undefined
  return fill === paint.fill && stroke === paint.stroke ? paint : { ...paint, fill, stroke }
}

/** Drawings side by side, 24 px apart, as one scene; conflicting palette tokens are namespaced instead of overwritten. */
const sheet = (scenes: ReadonlyArray<Scene.Scene>): Scene.Scene => {
  const [first] = scenes
  if (first === undefined || scenes.length === 1) return first ?? Scene.empty(0, 0)
  const marks: Array<Scene.Mark> = []
  const palette: Record<string, PaletteToken> = {}
  let x = 0
  scenes.forEach((s, i) => {
    const rename = new Map<string, string>()
    for (const [k, tok] of Object.entries(s.palette)) {
      const existing = Object.hasOwn(palette, k) ? palette[k] : undefined
      if (existing === undefined || sameToken(existing, tok)) {
        if (k === "__proto__") {
          Object.defineProperty(palette, k, { value: tok, writable: true, enumerable: true, configurable: true })
        } else palette[k] = tok
      } else {
        const alias = `s${i}-${k}`
        palette[alias] = tok
        rename.set(k, alias)
      }
    }
    for (const m of s.marks) {
      const [a, b, c, d, e, f] = m.transform ?? [1, 0, 0, 1, 0, 0]
      const paint = remapPaint(m.paint, rename)
      marks.push({
        ...m,
        id: `${i}-${m.id}`,
        transform: [a, b, c, d, e + x, f],
        ...(paint === undefined ? {} : { paint })
      })
    }
    x += s.width + 24
  })
  return { ...first, width: x - 24, height: Math.max(...scenes.map((s) => s.height)), marks, palette }
}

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
  const all = (yield* Diagram.Types).map(Served.typeOf)
  const types = all.map((d) => ({ type: d.name, use: d.guide.use, avoid: d.guide.avoid }))
  const d = all.find((t) => t.name === params.type)
  if (params.type !== undefined) {
    return d === undefined
      ? { _tag: "Types", types, advice: `No type here is named ${params.type}: pick one of these.` }
      : {
        _tag: "Type",
        type: d.name,
        advice: instructions,
        schema: Diagram.toJsonSchema(d),
        example: linesOf(d, d.guide.example),
        codes: [...Problem.codes, ...d.codes]
      }
  }
  if (params.need === undefined) return { _tag: "Types", types, advice: instructions }
  const words = (s: string) => new Set((s.toLowerCase().match(/[a-z][a-z0-9]+/g) ?? []).filter((w) => !STOP.has(w)))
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
    ? {
      _tag: "Types",
      types,
      advice: "No type fits these words: no diagram is an answer, and prose or a table may say it better."
    }
    : { _tag: "Types", types: ranked.slice(0, 3).map((x) => x.t), advice: `${best.type} fits best: ${best.use}` }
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
  return problems.some(Problem.isError) ? { ok: false, ...shared } : { ok: true, ...shared }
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
  const base = { problems: dedupeProblems([...r.problems, ...drawn.flatMap((d) => d.problems)]), words, ref }
  const as = params.as ?? "png"
  if (as === "words") return { _tag: "Words", ...base }
  if (as === "scene") return { _tag: "Scene", ...base, scene }
  if (as === "parts") {
    const parts = Scene.parts(scene).map((p) => {
      const cut = p.part.indexOf("/")
      const box: readonly [number, number, number, number] = [p.box.x, p.box.y, p.box.width, p.box.height]
      return { at: Keys.pointer([p.part.slice(0, cut), p.part.slice(cut + 1)]), role: p.role, label: p.label, box }
    })
    return { _tag: "Parts", ...base, parts }
  }
  const whole = sheet(drawn.map((d) => d.scene))
  const fail = (kind: string) => (e: { readonly reason: string }): DrawResult => ({
    _tag: "Refused",
    ...base,
    problems: [...base.problems, said("unsupported", `no ${kind}: ${e.reason}`, "warning")]
  })
  if (as === "svg") {
    return yield* Effect.match(Svg.writeWithFonts(whole, { scheme: params.scheme ?? "light" }), {
      onFailure: fail("SVG"),
      onSuccess: (svg): DrawResult => ({ _tag: "Svg", ...base, svg })
    })
  }
  return yield* Effect.match(Png.write(whole, { scheme: params.scheme, look }), {
    onFailure: fail("PNG"),
    onSuccess: (png): DrawResult => ({ _tag: "Png", ...base, png })
  })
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
  const ops = params.ops ?? linesPatch(r.diagram, r.model, params.lines ?? "", Run.limits(r.budget).maxSource)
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
  return yield* Effect.match(Png.write(sheet(sides.map((s) => s.scene))), {
    onFailure: (e): DiffResult => ({
      ...result,
      problems: [...result.problems, said("unsupported", `no PNG: ${e.reason}`, "warning")]
    }),
    onSuccess: (png): DiffResult => ({ ...result, png })
  })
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

/** Single verb table: every verb's description, schemas, handler and MCP validation refusal. */
const spec = <P, A>(
  description: string,
  params: Schema.Codec<P, unknown>,
  run: (params: P) => Effect.Effect<A, never, Requirements>,
  refused: (problem: Problem.Problem) => A
) => ({ description, params, run, refused })

// dprint-ignore
const TABLE = /*#__PURE__*/ (() => ({
  guide: spec("Which diagram type fits a need (no diagram is an answer), or one type's JSON Schema, example and codes.", GuideParams, guide, (p): GuideResult => ({ _tag: "Refused", advice: p.message })),
  check: spec("Checks a diagram: problems with their fixes, the salvaged diagram and a one-line summary.", CheckParams, check, (p): CheckResult => ({ ok: false, problems: [p], summary: p.message })),
  draw: spec("Draws a diagram: a PNG to look at, SVG, the scene, the parts with their boxes, or words.", DrawParams, draw, (p): DrawResult => ({ _tag: "Refused", problems: [p], words: p.message })),
  edit: spec("Edits a diagram with JSON Patch or line-form lines: the new diagram, its problems and the undo.", EditParams, edit, (p): EditResult => ({ ok: false, problems: [p], changes: p.message, undo: [] })),
  diff: spec("Compares two diagrams of one type by key: in words, as a patch, or as a picture.", DiffParams, diff, (p): DiffResult => ({ problems: [p], words: p.message, patch: [] })),
  moves: spec("The states a drag of one part can reach, each with its patch.", MovesParams, moves, (p): MovesResult => ({ problems: [p], choices: [] }))
}))()

/** One sentence per verb: the MCP tool description, the CLI help and the docs table. */
export const descriptions: Readonly<Record<Verb, string>> = /*#__PURE__*/ (() => ({
  guide: TABLE.guide.description,
  check: TABLE.check.description,
  draw: TABLE.draw.description,
  edit: TABLE.edit.description,
  diff: TABLE.diff.description,
  moves: TABLE.moves.description
}))()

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

// `Tool.dynamic` keeps MCP tool input validation inside our handler so bad inputs return `isError: false` structured
// refusals instead of `McpServer.registerToolkit` failing with JSON-RPC `InvalidParams`.
const tool = <const Name extends Verb, S>(name: Name, params: Schema.Top, success: Schema.Codec<S, unknown>) => {
  const doc = Schema.toJsonSchemaDocument(params)
  const parameters: JsonSchema.JsonSchema = Object.keys(doc.definitions).length === 0
    ? doc.schema
    : { ...doc.schema, $defs: doc.definitions }
  return Tool.dynamic(name, {
    description: TABLE[name].description,
    parameters,
    success,
    failureMode: "return"
  })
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

/**
 * The Toolkit's handlers: each tool runs its verb in the context the layer is built in (the host's types, fonts and
 * rasterizer), since a tool's handler has no requirements of its own.
 * @stability unstable
 */
export const toolkitLayer: Layer.Layer<Tool.HandlersFor<Tools>, never, Requirements> = /*#__PURE__*/ toolkit.toLayer(
  /*#__PURE__*/ Effect.map(/*#__PURE__*/ Effect.context<Requirements>(), (context) => {
    const run = <P, A>(spec: {
      readonly params: Schema.Codec<P, unknown>
      readonly run: (params: P) => Effect.Effect<A, never, Requirements>
      readonly refused: (problem: Problem.Problem) => A
    }) =>
    (input: unknown) =>
      Effect.flatMap(
        Effect.result(Schema.decodeUnknownEffect(Schema.toCodecJson(spec.params))(input)),
        (r) =>
          Result.isSuccess(r)
            ? Effect.provideContext(spec.run(r.success), context)
            : Effect.succeed(spec.refused(said("wrong-value", r.failure.message)))
      )
    return {
      guide: run(TABLE.guide),
      check: run(TABLE.check),
      draw: run(TABLE.draw),
      edit: run(TABLE.edit),
      diff: run(TABLE.diff),
      moves: run(TABLE.moves)
    }
  })
)

/** MCP options. Default verbs: guide, check, draw, edit. */
export interface McpOptions {
  readonly name?: string | undefined
  readonly version?: string | undefined
  readonly verbs?: ReadonlyArray<Verb> | undefined
}

const jsonText = (value: unknown): string => Result.getOrElse(writeJson(value), () => "{}")

/** Formats a result that may carry a PNG as `[image, text]` without base64-encoding the PNG inside the JSON side. */
const pictured =
  <A>(encodeMeta: (value: A) => unknown, bytesOf: (value: A) => Uint8Array | undefined) => (result: A) => {
    const bytes = bytesOf(result)
    const rest = { type: "text" as const, text: jsonText(encodeMeta(result)) }
    return bytes === undefined ? [rest] : [{ type: "image" as const, data: bytes, mimeType: "image/png" }, rest]
  }

const drawContent = /*#__PURE__*/ (() => {
  const encodeDraw = Schema.encodeSync(Schema.toCodecJson(DrawResult))
  const encodePngMeta = Schema.encodeSync(Schema.toCodecJson(DrawPngMeta))
  return pictured<DrawResult>(
    (
      r
    ) => (r._tag === "Png"
      ? encodePngMeta({ _tag: r._tag, problems: r.problems, words: r.words, ref: r.ref })
      : encodeDraw(r)),
    (r) => (r._tag === "Png" ? r.png : undefined)
  )
})()

const diffContent = /*#__PURE__*/ (() => {
  const encodeDiff = Schema.encodeSync(Schema.toCodecJson(DiffResult))
  return pictured<DiffResult>(
    (r) => encodeDiff(r.png === undefined ? r : { problems: r.problems, words: r.words, patch: r.patch }),
    (r) => r.png
  )
})()

const PROTOCOLS = [
  McpProtocol.v2025_11_25,
  McpProtocol.v2025_06_18,
  McpProtocol.v2025_03_26,
  McpProtocol.v2024_11_05
] as const

const mcpBase = (options: McpOptions | undefined) => {
  const one = {
    guide: McpServer.toolkit(Toolkit.make(toolkit.tools.guide)),
    check: McpServer.toolkit(Toolkit.make(toolkit.tools.check)),
    draw: McpServer.toolkit(Toolkit.make(toolkit.tools.draw), { content: { draw: drawContent } }),
    edit: McpServer.toolkit(Toolkit.make(toolkit.tools.edit)),
    diff: McpServer.toolkit(Toolkit.make(toolkit.tools.diff), { content: { diff: diffContent } }),
    moves: McpServer.toolkit(Toolkit.make(toolkit.tools.moves))
  }
  const chosen = (options?.verbs ?? ["guide", "check", "draw", "edit"]).map((v) => one[v])
  return {
    name: options?.name ?? "effect-diagram",
    version: options?.version ?? "1.0.0",
    instructions,
    protocols: PROTOCOLS,
    registrations: Layer.provide(Layer.mergeAll(Layer.empty, ...chosen), toolkitLayer)
  }
}

/**
 * The MCP server registrations and protocol configuration, ready for `effect/ai/McpTest.makeClient` or custom transports.
 * @stability unstable
 */
export const mcp = (options?: McpOptions) => mcpBase(options)

/**
 * The MCP server over stdio (`effect-diagram mcp`).
 * @stability unstable
 */
export const mcpStdio = (options?: McpOptions): Layer.Layer<never, never, Stdio.Stdio | Requirements> =>
  Layer.orDie(McpServer.layerStdio(mcpBase(options)))

/**
 * The MCP server on an HttpRouter (a docs site's `/mcp`, so a visitor's agent can add it by URL).
 * @stability unstable
 */
export const mcpHttp = (
  options?: McpOptions & {
    readonly path?: string | undefined
    readonly allowedOrigins?: ReadonlyArray<string> | undefined
    readonly maxSessions?: number | "unbounded" | undefined
  }
): Layer.Layer<never, never, HttpRouter.HttpRouter | Requirements> =>
  Layer.orDie(McpServer.layerHttp({
    ...mcpBase(options),
    path: options?.path === undefined ? "/mcp" : `/${options.path.replace(/^\/+/, "")}`,
    ...(options?.allowedOrigins === undefined ? {} : { allowedOrigins: options.allowedOrigins }),
    ...(options?.maxSessions === undefined ? {} : { maxSessions: options.maxSessions })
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

const safeSlug = (name: string, used: Set<string>): string => {
  const base = /^[A-Za-z0-9_-]+$/.test(name)
    ? name
    : name.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "diagram"
  let candidate = base
  for (let n = 2; used.has(candidate); n++) candidate = `${base}-${n}`
  used.add(candidate)
  return candidate
}

/**
 * An Agent Skill generated from the Schemas: the loop to follow and one page per type.
 * Sanitizes diagram names to single safe filename segments under `types/` (never allowing path traversal).
 * @stability unstable
 */
export const skill = (types: ReadonlyArray<Diagram.Any>): Skill.Skill => {
  const used = new Set<string>()
  const entries = types.map((d) => ({ d, file: `types/${safeSlug(d.name, used)}.md` }))
  return Skill.make({
    frontmatter: {
      name: "effect-diagram",
      description: "Draw, check and edit diagrams (flowcharts, sequences, charts, maps) as data with effect-diagram."
    },
    instructions: [instructions, "", ...entries.map(({ d, file }) => `- ${d.name}: ${d.guide.use} See ${file}.`)].join(
      "\n"
    ),
    files: Object.fromEntries(entries.map(({ d, file }) => [
      file,
      `# ${d.name}\n\nUse: ${d.guide.use}\n\nAvoid: ${d.guide.avoid}\n\nExample, in the line form:\n\n\`\`\`\n${
        linesOf(d, d.guide.example).trimEnd()
      }\n\`\`\`\n\nJSON Schema:\n\n\`\`\`json\n${
        Result.getOrElse(prettyJson(Diagram.toJsonSchema(d)), () => "{}")
      }\n\`\`\`\n`
    ]))
  })
}
