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
})
