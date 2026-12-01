import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { readFileSync } from "node:fs"
import { Picture, Svg } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Info } from "effect-diagram/types"
import { encoded } from "../harness.ts"
import { typeOf } from "../reading.ts"

const read = (text: string): Info.Model => Result.getOrThrow(Mermaid.Info.decode(text))

describe("info", () => {

  it("is registered, with its schema and its version held to package.json", () => {
    expect(typeOf("info").type).toBe(Info.type)
    expect(typeOf("info").Model).toBe(Info.Model)
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string; name: string }
    expect(Info.VERSION).toBe(pkg.version)
    expect(Info.NAME).toBe(pkg.name)
  })

  it("reads a title, an accessible title and description in either form", () => {
    expect(read("info showInfo\ntitle  Hello   there\naccTitle: Short\naccDescr: Long words")).toEqual({
      showInfo: true,
      title: "Hello there",
      accTitle: "Short",
      accDescr: "Long words"
    })
    expect(read("---\ntitle: From the front matter\n---\ninfo").title).toBe("From the front matter")
    expect(read("info\naccDescr {\n  one\n   two\n}").accDescr).toBe("one\ntwo")
  })

  it("says where a text can't be read, with the line and the column", () => {
    const failed = Mermaid.Info.decode("info\nshowInfo x\n")
    expect(Result.isFailure(failed)).toBe(true)
    if (Result.isFailure(failed)) {
      const [problem] = failed.failure.problems
      expect(problem?.at?.line).toBe(2)
      expect(problem?.at?.source).toBe("showInfo x")
      expect(problem?.fix).not.toBe("")
    }
    expect(Result.isFailure(Mermaid.Info.decode("pie\n"))).toBe(true)
  })

  it("draws the title over the version, centered, with nothing for the checks to find", () => {
    const picture = Info.type.draw({ showInfo: true, title: "A longer title than the version" })
    expect(picture.marks.map((mark) => mark.id)).toEqual(["title", "version"])
    expect(Picture.problems(picture)).toEqual([])
    const [title, version] = picture.marks
    expect((title?.words?.weight)).toBe(600)
    expect(title?.shape.type === "text" && version?.shape.type === "text" && title.shape.y < version.shape.y).toBe(true)
    expect(Svg.render(picture)).toContain(`${Info.NAME} v${Info.VERSION}`)
    expect(Info.type.draw({ showInfo: false }).marks.map((mark) => mark.id)).toEqual(["version"])
  })

  it("says itself in words", () => {
    const text = Info.type.describe({ showInfo: true, title: "About", accDescr: "Which version drew this" })
    expect(text).toContain("# About")
    expect(text).toContain("Which version drew this")
  })

  it("writes the model back as Mermaid it reads the same", () => {
    for (const model of [
      { showInfo: false },
      { showInfo: true, title: "Title" },
      { showInfo: true, title: "T", accTitle: "A", accDescr: "one\ntwo" },
      { showInfo: false, accDescr: "plain" }
    ] satisfies ReadonlyArray<Info.Model>) {
      expect(read(encoded(Mermaid.Info, model))).toEqual(model)
    }
  })

  it("decodes through its schema", () => {
    expect(Result.isSuccess(Schema.decodeUnknownResult(Info.Model)({ showInfo: true, title: "x" }))).toBe(true)
    expect(Result.isFailure(Schema.decodeUnknownResult(Info.Model)({ title: 3 }))).toBe(true)
  })
})
