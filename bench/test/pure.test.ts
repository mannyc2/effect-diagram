import { describe, expect, it } from "@effect/vitest"
import { findings } from "../lib/pure.ts"

const lines = async (text: string) => (await findings("x.ts", text)).map((f) => `${f.line}:${f.column} ${f.what}`)

describe("the PURE-mark rule", () => {
  it("passes marked module-level calls and leaves functions alone", async () => {
    expect(
      await lines([
        "import * as Schema from \"effect/Schema\"",
        "export const A = /*#__PURE__*/ Schema.Struct({ a: Schema.String })",
        "export const B = /*#__PURE__*/ Schema.Struct({}).pipe(/*#__PURE__*/ Schema.annotate({}))",
        "export const C = () => Schema.Struct({})",
        "export class D extends /*#__PURE__*/ Schema.Class<D>(\"D\")({}) {}"
      ].join("\n"))
    ).toEqual([])
  })

  it("finds an unmarked call, an unmarked argument call inside a marked one, and code that runs at load", async () => {
    expect(
      await lines([
        "import * as Schema from \"effect/Schema\"",
        "export const A = Schema.Struct({})",
        "export const B = /*#__PURE__*/ Schema.String.pipe(Schema.check(() => true))",
        "export class C extends Schema.Class<C>(\"C\")({}) { static x = new Map() }",
        "console.log(\"loaded\")",
        "export default make()"
      ].join("\n"))
    ).toEqual([
      "2:18 module-level call without /*#__PURE__*/",
      "3:51 module-level call without /*#__PURE__*/",
      "4:24 module-level call without /*#__PURE__*/",
      "4:62 module-level call without /*#__PURE__*/",
      "5:1 statement runs code at module load",
      "6:16 module-level call without /*#__PURE__*/"
    ])
  })

  it("finds a read of a call's result and a spread, which Bun keeps marked or not, and passes a chain", async () => {
    expect(
      await lines([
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
      ].join("\n"))
    ).toEqual([
      "2:71 module-level read of a call's result (Bun keeps it, marked or not)",
      "4:25 module-level object spread (Bun keeps it, even of a literal)",
      "5:26 module-level object spread (Bun keeps it, even of a literal)",
      "8:59 module-level read of a call's result (Bun keeps it, marked or not)",
      "9:33 module-level spread of a non-literal (Bun keeps it)"
    ])
  })
})
