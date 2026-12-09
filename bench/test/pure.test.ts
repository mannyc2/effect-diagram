import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Path from "effect/Path"
import { findings } from "../lib/pure.ts"

const lines = (text: ReadonlyArray<string>) =>
  Effect.map(findings("x.ts", Array.join(text, "\n")), Array.map((f) => `${f.line}:${f.column} ${f.what}`))

layer(Path.layer)("the PURE-mark rule", (it) => {
  it.effect("passes marked module-level calls and leaves functions alone", () =>
    Effect.gen(function*() {
      expect(
        yield* lines([
          "import * as Schema from \"effect/Schema\"",
          "export const A = /*#__PURE__*/ Schema.Struct({ a: Schema.String })",
          "export const B = /*#__PURE__*/ Schema.Struct({}).pipe(/*#__PURE__*/ Schema.annotate({}))",
          "export const C = () => Schema.Struct({})",
          "export class D extends /*#__PURE__*/ Schema.Class<D>(\"D\")({}) {}"
        ])
      ).toEqual([])
    }))

  it.effect("finds an unmarked call, an unmarked argument call inside a marked one, and code that runs at load", () =>
    Effect.gen(function*() {
      expect(
        yield* lines([
          "import * as Schema from \"effect/Schema\"",
          "export const A = Schema.Struct({})",
          "export const B = /*#__PURE__*/ Schema.String.pipe(Schema.check(() => true))",
          "export class C extends Schema.Class<C>(\"C\")({}) { static x = new Map() }",
          "console.log(\"loaded\")",
          "export default make()"
        ])
      ).toEqual([
        "2:18 module-level call without /*#__PURE__*/",
        "3:51 module-level call without /*#__PURE__*/",
        "4:24 module-level call without /*#__PURE__*/",
        "4:62 module-level call without /*#__PURE__*/",
        "5:1 statement runs code at module load",
        "6:16 module-level call without /*#__PURE__*/"
      ])
    }))

  it.effect("finds a read of a call's result and a spread, which Bun keeps marked or not, and passes a chain", () =>
    Effect.gen(function*() {
      expect(
        yield* lines([
          "import * as Schema from \"effect/Schema\"",
          "export const Read = /*#__PURE__*/ Schema.Struct({ b: Schema.String }).fields",
          "const base = /*#__PURE__*/ Schema.Struct({ a: Schema.String })",
          "export const Spread = { ...base.fields }",
          "export const Literal = { ...{ a: 1 } }",
          "export const Chain = /*#__PURE__*/ Schema.Struct({}).annotate({ title: \"t\" })",
          "export const Twice = /*#__PURE__*/ (/*#__PURE__*/ Schema.Struct({})).annotate({})",
          "export const First = /*#__PURE__*/ Schema.Literals([\"a\"])[0]",
          "export const Items = [...[\"a\"], ...names]",
          "export const Later = () => ({ ...base.fields, b: Schema.Struct({}).fields })"
        ])
      ).toEqual([
        "2:71 module-level read of a call's result (Bun keeps it, marked or not)",
        "4:25 module-level object spread (Bun keeps it, even of a literal)",
        "4:33 module-level read off a local or imported binding (Bun keeps it)",
        "5:26 module-level object spread (Bun keeps it, even of a literal)",
        "8:59 module-level read of a call's result (Bun keeps it, marked or not)",
        "9:33 module-level spread of a non-literal (Bun keeps it)"
      ])
    }))

  it.effect("finds a read off the module's own bindings or two levels into a namespace, not off a global", () =>
    Effect.gen(function*() {
      expect(
        yield* lines([
          "import * as Schema from \"effect/Schema\"",
          "import Default, { Struct } from \"effect/Schema\"",
          "const base = /*#__PURE__*/ Schema.Struct({ a: Schema.String })",
          "const { pick } = /*#__PURE__*/ Schema.Struct({})",
          "export const Local = /*#__PURE__*/ Schema.Struct({ b: base.fields.a })",
          "export const Imported = Struct.name",
          "export const Defaulted = Default[\"x\"]",
          "export const Picked = pick.length",
          "export const Deep = /*#__PURE__*/ Schema.Struct({ c: Schema.String.ast })",
          "export const Deeper = Schema.String.ast.annotations",
          "export const Single = /*#__PURE__*/ Schema.Struct({ d: Schema.Number, e: Schema[\"Boolean\"] })",
          "export const Called = /*#__PURE__*/ Schema.String.pipe(/*#__PURE__*/ Schema.check(/*#__PURE__*/ Schema.isMinLength(1)))",
          "export const Method = /*#__PURE__*/ base.pipe(/*#__PURE__*/ Schema.annotate({}))",
          "export const Global = Number.MAX_SAFE_INTEGER + Math.PI",
          "export const Later = () => base.fields"
        ])
      ).toEqual([
        "5:60 module-level read off a local or imported binding (Bun keeps it)",
        "6:32 module-level read off a local or imported binding (Bun keeps it)",
        "7:34 module-level read off a local or imported binding (Bun keeps it)",
        "8:28 module-level read off a local or imported binding (Bun keeps it)",
        "9:68 module-level read two levels into a namespace (Bun keeps it)",
        "10:37 module-level read two levels into a namespace (Bun keeps it)"
      ])
    }))
})
