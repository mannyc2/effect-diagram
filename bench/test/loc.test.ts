import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { countText } from "../lib/loc.ts"

// Each expectation is research/tools/loc.py's own output on the same text (run once when this test was written).
describe("loc (the bun port of loc.py)", () => {
  it("counts code, comment-only and blank lines as loc.py does", () => {
    const text = Array.join([
      "const a = 1 // trailing",
      "// only a comment",
      "",
      "   ",
      "/* block",
      "   still block",
      "*/",
      "const b = \"//not a comment\"",
      "const c = `line one",
      "",
      "line three // in template`",
      "/** JSDoc */ const d = 2",
      "/**",
      " * Doc",
      " */",
      "export {}",
      ""
    ], "\n")
    expect(countText(text)).toEqual({ total: 16, blank: 3, comment: 7, code: 6 })
  })

  it("keeps quotes and comments apart", () => {
    const text = "const s = '/* not */' + \"x\" /* c */\n  /* one */ /* two */\nlet t = `${'`'}`\n"
    expect(countText(text)).toEqual({ total: 3, blank: 0, comment: 1, code: 2 })
  })

  it("splits lines as Python's str.splitlines does", () => {
    expect(countText("a\r\nb\rc d")).toEqual({ total: 4, blank: 0, comment: 0, code: 4 })
    expect(countText("")).toEqual({ total: 0, blank: 0, comment: 0, code: 0 })
  })
})
