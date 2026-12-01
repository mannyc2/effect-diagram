import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Picture, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { TreeView as Types } from "effect-diagram/types"
import { corpus, encoded, wordsOnWords } from "../harness.ts"

const reader = Mermaid.TreeView
const read = (text: string): Types.Model => Result.getOrThrow(reader.decode(text))

describe("treeView", () => {
  const text = `treeView-beta\n    src/\n        App.tsx :::highlight icon(logos:react) ## main component\n        index.ts\n    package.json ## manifest`

  it("reads nesting, classes, icons and notes", () => {
    const model = read(text)
    expect(model.entries.map((entry) => [entry.name, entry.kind, entry.children.length])).toEqual([["src", "directory", 2], ["package.json", "file", 0]])
    expect(model.entries[0]?.children[0]).toEqual({ name: "App.tsx", kind: "file", icon: "logos:react", class: "highlight", description: "main component", children: [] })
  })

  it("reads the box-drawing form as the indented form", () => {
    const box = read(corpus("treeview")[0] ?? "")
    expect(box.entries.map((entry) => entry.name)).toEqual(["src", "package.json", "README.md"])
    expect(box.entries[0]?.children.map((entry) => entry.name)).toEqual(["index.ts", "utils.ts"])
  })

  it("works out icons from the config", () => {
    const withConfig = read(corpus("treeview")[6] ?? "")
    const icons = (entries: ReadonlyArray<Types.Entry>): Array<string | null> => entries.flatMap((entry) => [entry.icon ?? null, ...icons(entry.children)])
    expect(icons(withConfig.entries)).toEqual(["mermaid-treeview:folder", "material-icon-theme:react-ts", "material-icon-theme:typescript", "material-icon-theme:docker", null, "mermaid-treeview:file"])
    expect(icons(read(corpus("treeview")[8] ?? "").entries)).toEqual(["mermaid-treeview:folder", null, "mermaid-treeview:file"])
    expect(icons(read(corpus("treeview")[3] ?? "").entries)).toEqual([null, null, null, null])
  })

  it("points at the line of an entry with no name, in the box-drawing form", () => {
    const failed = reader.decode(`treeView-beta\n├── a\n└──\n`)
    expect(Result.isFailure(failed)).toBe(true)
    if (Result.isFailure(failed)) expect(failed.failure.problems[0]?.at?.line).toBe(3)
  })

  it("points at the line of text it can't read", () => {
    const failed = reader.decode(`graph\n  a`)
    expect(Result.isFailure(failed)).toBe(true)
    if (Result.isFailure(failed)) expect(failed.failure.problems[0]?.at?.line).toBe(1)
  })

  it("checks a name and an empty tree", () => {
    expect(Types.type.check(Types.make({ entries: [{ name: " " }] })).map((problem) => problem.code)).toEqual(["treeview-name"])
    expect(Types.type.check(Types.make({ entries: [] })).map((problem) => problem.code)).toEqual(["treeview-empty"])
  })

  it("draws with nothing on anything, whole and narrow", () => {
    const model = read(text.replace("manifest", "a note that goes on for a good while longer than the names"))
    for (const room of [undefined, 220]) {
      const picture = Types.type.draw(model, { room })
      expect(Picture.problems(picture)).toEqual([])
      expect(wordsOnWords(picture)).toEqual([])
    }
    expect(Types.type.draw(model, { room: 220 }).width).toBeLessThan(Types.type.draw(model).width)
  })

  it("names an entry by its path of names from the top, which a reorder keeps", () => {
    const ids = (model: Types.Model): ReadonlyArray<string> => Types.type.draw(model).marks.map((mark) => mark.id).sort()
    const named = ids(read(text))
    expect(named).toEqual(["guide:src", "icon:src/App.tsx", "name:package.json", "name:src", "name:src/App.tsx", "name:src/index.ts", "note:package.json", "note:src/App.tsx", "row:src/App.tsx"])
    const reordered = `treeView-beta\n    package.json ## manifest\n    src/\n        index.ts\n        App.tsx :::highlight icon(logos:react) ## main component`
    expect(ids(read(reordered))).toEqual(named)
    // Two entries of one name in one directory are numbered, and a `/` in a name is written `%2F`.
    expect(ids(Types.make({ entries: [{ name: "a" }, { name: "a/b", children: [{ name: "c" }, { name: "c" }] }] }))).toEqual(["guide:a%2Fb", "name:a", "name:a%2Fb", "name:a%2Fb/c", "name:a%2Fb/c#2"])
  })

  it("says the tree in words", () => {
    expect(Types.type.describe(read(text))).toContain("  - App.tsx: main component")
  })

  it("round trips", () => {
    for (const source of [text, corpus("treeview")[10] ?? "", corpus("treeview")[11] ?? ""]) {
      const model = read(source)
      expect(read(encoded(reader, model))).toEqual(model)
    }
  })

  it("passes the type's own checks", () => {
    expect(Type.problems(Types.type, read(text))).toEqual([])
  })
})
