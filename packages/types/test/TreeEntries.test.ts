/**
 * A tree view's entries: what each line says of a file or a directory, which directory it is in, by its indent or by the
 * box drawing `tree` prints, and how it is written back.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { TreeView } from "@effect-diagram/types/types/treeview"
import { mermaid } from "@effect-diagram/types/types/treeview/mermaid"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(TreeView, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts
type Entry = TreeView["entries"][number]
/** Each entry's name and the name of the directory it is in. */
const tree = (text: string) => {
  const entries = read(`treeView-beta\n${text}`).model?.entries ?? []
  const nameOf = (id: string | undefined) =>
    Array.map(Array.filter(entries, (e) => e.id === id), (e) => e.name ?? e.id)[0]
  return Array.map(entries, (e) => [e.name ?? e.id, nameOf(e.parent)])
}

describe("an entry in Mermaid's treeView-beta", () => {
  const cases: ReadonlyArray<readonly [line: string, entry: Omit<Entry, "id">, written?: string]> = [
    ["src/", { name: "src", kind: "directory" }],
    ["readme", { name: "readme" }],
    ["\"my file\"", { name: "my file" }, "my file"],
    ["'my dir/'", { name: "my dir", kind: "directory" }, "my dir/"],
    ["readme :::new", { name: "readme", class: "new" }],
    ["readme icon(logos:react)", { name: "readme", icon: "logos:react" }],
    ["readme icon(none)", { name: "readme" }, "readme"],
    ["readme icon()", { name: "readme" }, "readme"],
    ["readme ## read this first", { name: "readme", note: "read this first" }],
    ["readme ##", { name: "readme" }, "readme"],
    [
      "readme icon(book) :::new ## first",
      { name: "readme", class: "new", icon: "book", note: "first" },
      "readme :::new icon(book) ## first"
    ],
    ["\"a ## b\"", { name: "a ## b" }],
    ["\"## b\"", { name: "## b" }],
    ["'\"b\"'", { name: "\"b\"" }]
  ]
  for (const [line, entry, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const { model, problems } = read(`treeView-beta\n${line}`)
      expect(problems).toEqual([])
      const got = Array.map(model?.entries ?? [], ({ id, name = id, ...rest }) => ({ name, ...rest }))
      expect(got).toEqual([entry])
      if (model === undefined) return
      const { problems: lost, text } = write(model)
      expect([lines(text), lost]).toEqual([["treeView-beta", written], []])
    })
  }

  it("called title is an entry after the first, and the diagram's title before", () => {
    const { model } = read("treeView-beta\ntitle Files\nsrc/\n    title page")
    expect(model?.title).toBe("Files")
    expect(tree("title Files\nsrc/\n    title page")).toEqual([["src", undefined], ["title page", "src"]])
  })
})

describe("the directory an entry is in", () => {
  it("is the last one above it that is indented less", () => {
    expect(tree("a/\n  b/\n    c\n  d\ne")).toEqual([
      ["a", undefined],
      ["b", "a"],
      ["c", "b"],
      ["d", "a"],
      ["e", undefined]
    ])
  })

  const drawings: ReadonlyArray<readonly [name: string, text: string]> = [
    ["with three dashes' room", "a/\n├── b/\n│   ├── c\n│   └── d\n└── e"],
    ["with less room", "a/\n├─ b/\n│  ├─ c\n│  └─ d\n└─ e"],
    ["with heavy lines", "a/\n┣━━ b/\n┃   ┣━━ c\n┃   ┗━━ d\n┗━━ e"],
    ["with lines of nothing between", "a/\n│\n├── b/\n│   ├── c\n│   └── d\n│\n└── e"]
  ]
  for (const [name, text] of drawings) {
    it(`is what tree draws it under, ${name}`, () => {
      expect(tree(text)).toEqual([["a", undefined], ["b", "a"], ["c", "b"], ["d", "b"], ["e", "a"]])
    })
  }

  it("is written by its indent, and read back the same", () => {
    const { model } = read("treeView-beta\na/\n├── b/\n│   └── c\n└── d")
    if (model === undefined) return expect.fail("not read")
    const { problems, text } = write(model)
    expect([lines(text), problems]).toEqual([["treeView-beta", "a/", "b/", "c", "d"], []])
    expect(read(text).model).toEqual(model)
  })

  it("an entry of one name in two directories has two ids", () => {
    const { model } = read("treeView-beta\na/\n  x\nb/\n  x")
    expect(Array.map(model?.entries ?? [], (e) => e.name ?? e.id)).toEqual(["a", "x", "b", "x"])
    expect(new Set(Array.map(model?.entries ?? [], (e) => e.id)).size).toBe(4)
  })
})

describe("a tree view's alt text", () => {
  it("lists each entry under its directory, with its note, and counts files and directories", () => {
    const entries: ReadonlyArray<Entry> = [
      { id: "src", kind: "directory" },
      { id: "main", name: "main.ts", parent: "src", note: "starts here" },
      { id: "top" },
      { id: "lib", parent: "src", kind: "directory" },
      { id: "util", parent: "lib", kind: "file" }
    ]
    expect(Diagram.describe(TreeView, { title: "App", entries })).toBe(
      "App: a tree view of 3 files and 2 directories.\n- src/\n  - main.ts: starts here\n  - lib/\n    - util\n- top"
    )
  })
})
