/**
 * What `Agent` shares with its implementation: each verb's request and answer as Schemas, the `RefId` an answer
 * carries, the `Refs` store a request's `{ ref }` names, and what every verb needs (`Requirements`). `Agent`
 * re-exports them; the verbs, the toolkit and the MCP server import them from here.
 */
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

/** JSON text to a value, and a value to JSON text, as every verb and the MCP server read and write it. */
export const readJson = /*#__PURE__*/ Schema.decodeUnknownResult(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))
export const writeJson = /*#__PURE__*/ Schema.encodeUnknownResult(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))

const opt = Schema.optional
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
/** A JSON Schema document, as `guide` and `cast` give a type's. */
export const GuideSchema = /*#__PURE__*/ Schema.Struct({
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
  /*#__PURE__*/ Schema.TaggedStruct("Types", { types: GuideTypes, advice: Schema.String }),
  /*#__PURE__*/ Schema.TaggedStruct("Type", {
    type: Schema.String,
    advice: Schema.String,
    schema: GuideSchema,
    example: Schema.String,
    codes: GuideCodes
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Refused", { advice: Schema.String })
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
  look: /*#__PURE__*/ field(Look.OverrideSchema, "A look override: palette, metrics and rules"),
  scheme: /*#__PURE__*/ field(/*#__PURE__*/ Schema.Literals(["light", "dark"]), "light or dark")
})
export type DrawParams = typeof DrawParams.Type

const Box = /*#__PURE__*/ Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite])
const DrawParts = /*#__PURE__*/ Schema.Array(
  /*#__PURE__*/ Schema.Struct({ at: Schema.String, role: Schema.String, label: Schema.String, box: Box })
)
const drawVariant = <const T extends string, F extends Schema.Struct.Fields>(tag: T, extra: F) =>
  Schema.TaggedStruct(tag, { problems, words: Schema.String, ref, ...extra })

/** A PNG answer without its bytes: what MCP writes as text beside the image. */
export const DrawPngMeta = /*#__PURE__*/ drawVariant("Png", {})

export const DrawResult = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ drawVariant("Png", { png: Schema.Uint8Array }),
  /*#__PURE__*/ drawVariant("Svg", { svg: Schema.String }),
  /*#__PURE__*/ drawVariant("Scene", { scene: Scene.Schema }),
  /*#__PURE__*/ drawVariant("Parts", { parts: DrawParts }),
  /*#__PURE__*/ drawVariant("Words", {}),
  /*#__PURE__*/ Schema.TaggedStruct("Refused", { problems, words: Schema.String, ref: optRef })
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

/** The comparison; `png` the two side by side, or `svg` where the host draws no PNGs. */
export const DiffResult = /*#__PURE__*/ Schema.Struct({
  problems,
  words: Schema.String,
  patch: Patch.Patch,
  png,
  svg: optStr
})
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

/** Recent diagrams by salted content digest (a bounded LRU with optional TTL), so a call can send `{ ref }`. */
export class Refs extends /*#__PURE__*/ Context.Service<Refs, {
  readonly put: (input: { readonly type: string; readonly model: unknown }) => Effect.Effect<RefId>
  readonly get: (key: RefId) => Effect.Effect<{ readonly type: string; readonly model: unknown } | undefined>
}>()("effect-diagram/Agent/Refs") {}

/** Options for the in-memory `Refs` store: bounded LRU `capacity` (>= 1, default 64), optional `ttlMs` and `nonce`. */
export interface RefsOptions {
  readonly capacity?: number | undefined
  readonly ttlMs?: number | undefined
  readonly nonce?: string | undefined
}

/**
 * What every verb needs: refs, text metrics and fonts; the types served are `Diagram.Types`. A rasterizer is
 * optional (`Png.Rasterizer`): without one, a PNG asked for comes back as SVG with a note.
 */
export type Requirements = Refs | Text.TextMetrics | Text.Fonts
