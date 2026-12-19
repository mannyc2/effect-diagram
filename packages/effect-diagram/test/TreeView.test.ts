import { expect, layer } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { TreeView } from "effect-diagram/types/treeview"
import type { Model_ as Model } from "effect-diagram/types/treeview"
import { mermaid } from "effect-diagram/types/treeview/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "./corpus/treeview-docs.json" with { type: "json" }
import { isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(TreeView, mermaid)
const model = (text: string): Model => td.reading().succeed(text).model
const write = td.writing().succeed
const draw = (m: Model, width = 1440) => td.drawing().succeedEffect(m, { width })
const laws = td.laws()
const mark = (scene: Scene.Scene, id: string) => Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))

layer(Testing.TestTextMetrics.layer())("TreeView", (it) => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(TreeView)
      expect(Array.map(results, (r) => r.law)).toEqual([
        "roundTrip",
        "drawTotal",
        "fitSound",
        "patchInverse",
        "contrast",
        "layoutHonest",
        "nearStill",
        "groupsCompose",
        "paintOnly",
        "cameraText",
        "reducedCuts"
      ])
      expect(Array.map(Array.filter(results, (r) => !r.ok), (r) => `${r.law}: ${r.message}`)).toEqual([])
    }))

  it.effect("the corpus law holds on Mermaid's 13 examples", () => laws.verifyCorpusEffect(docs, "treeView", 13))

  it("reads the indented and the box-drawing forms alike, names bare or quoted, and the annotations", () => {
    const indented = model(`treeView-beta
    title Project
    src/
        App.tsx :::highlight icon(logos:react) ## main component
        "my notes.txt" icon(none)
    src/
    .env ## environment variables`)
    expect(indented.title).toBe("Project")
    expect(indented.entries).toEqual([
      { id: "src", kind: "directory" },
      { id: "App.tsx", parent: "src", class: "highlight", icon: "logos:react", note: "main component" },
      { id: "my_notes.txt", name: "my notes.txt", parent: "src" },
      { id: "src_2", name: "src", kind: "directory" },
      { id: ".env", note: "environment variables" }
    ])
    const boxed = model("treeView-beta\n├── src/\n│   ├── App.tsx\n│   └── lib/\n│       └── a.ts\n└── README.md\n")
    const plain = model("treeView-beta\n  src/\n    App.tsx\n    lib/\n      a.ts\n  README.md\n")
    expect(boxed.entries).toEqual(plain.entries)
    expect(Array.map(boxed.entries, (e) => e.parent)).toEqual([undefined, "src", "src", "lib", undefined])
  })

  it("writes the indented form Mermaid reads back, quoting a name the bare form would misread", () => {
    const m: Model = {
      title: "Tree",
      entries: [
        { id: "src", kind: "directory" },
        { id: "a_b", name: "a ## b", parent: "src", class: "hot", note: "see this" },
        { id: "title_x", name: "title x" }
      ]
    }
    const { problems, text } = write(m)
    expect(problems).toEqual([])
    expect(text).toContain("treeView-beta\n  src/\n    \"a ## b\" :::hot ## see this\n  \"title x\"\n")
    expect(model(text)).toEqual(m)
  })

  it.effect("draws rows in order, each entry indented under its directory, directories bold, notes in a column", () =>
    Effect.gen(function*() {
      const m = model(docs[1] ?? "")
      const { problems, scene } = yield* draw(m)
      const at = (id: string) => scene.points[`entries/${id}`] ?? { x: NaN, y: NaN }
      const ids = Array.map(m.entries, (e) => e.id)
      Array.forEach(ids.slice(1), (id, i) => expect(at(id).y).toBeGreaterThan(at(ids[i] ?? "").y))
      const left = (id: string) => {
        const box = mark(scene, `entries/${id}`)
        return isRect(box) ? box.x : NaN
      }
      expect(left("App.tsx")).toBeGreaterThan(left("src"))
      expect(left("index.ts")).toBe(left("App.tsx"))
      expect(left(".env")).toBe(left("src"))
      const label = mark(scene, "entries/src#label")
      expect(isText(label) && label.font.weight).toBe(600)
      expect(mark(scene, "entries/App.tsx")?.paint?.fill).toBe("accentTint")
      const notes = Array.filter(scene.marks, (n) => n.role === "note")
      expect(Array.map(notes, (n) => n.part)).toEqual(["entries/App.tsx", "entries/index.ts", "entries/.env"])
      expect(new Set(Array.map(notes, (n) => isText(n) && n.x)).size).toBe(1)
      expect(Array.map(Array.filter(scene.marks, (n) => n.role === "edge"), (n) => n.part)).toEqual([
        "entries/App.tsx",
        "entries/index.ts"
      ])
      expect(Array.map(Array.filter(problems, (p) => p.code === "omitted"), (p) => [p.severity, p.at])).toEqual([
        ["warning", "/entries/App.tsx/icon"]
      ])
    }))

  it.effect("wraps each note in the room after the names, its row as tall, and keeps every row 24 px to press", () =>
    Effect.gen(function*() {
      // The Filesystem Hierarchy Standard's descriptions (the docs' treeview-fhs): at 390 px each note ran on one line,
      // the drawing grew past its room and scaled, and the root's "/" was 20 px across.
      const fhs: ReadonlyArray<readonly [string, string]> = [
        ["bin", "Essential command binaries"],
        ["boot", "Static files of the boot loader"],
        ["lib", "Essential shared libraries and kernel modules"],
        ["lib<qual>", "Alternate format essential shared libraries (optional)"],
        ["mnt", "Mount point for mounting a filesystem temporarily"],
        ["root", "Home directory for the root user (optional)"],
        ["srv", "Data for services provided by this system"],
        ["usr", "Shareable, read-only data"],
        ["var", "Variable data files"]
      ]
      const under: ReadonlyArray<readonly [string, string, string]> = [
        ["usr", "local", "Local hierarchy (empty after main installation)"],
        ["usr", "libexec", "Binaries run by other programs (optional)"],
        ["var", "tmp", "Temporary files preserved between system reboots"],
        ["var", "yp", "Network Information Service (NIS) database files (optional)"]
      ]
      const m: Model = {
        entries: [
          { id: "top", name: "/", kind: "directory" },
          ...Array.map(fhs, ([dir, note]) => ({
            id: String.replace(dir, /\W/g, ""),
            name: dir,
            parent: "top",
            kind: "directory" as const,
            note
          })),
          ...Array.map(under, ([parent, dir, note]) => ({
            id: `${parent}-${dir}`,
            name: dir,
            parent,
            kind: "directory" as const,
            note
          }))
        ]
      }
      for (const width of [390, 1440]) {
        const { problems, scene } = yield* draw(m, width)
        expect([scene.width <= width, scene.fit.scale], `at ${width}`).toEqual([true, 1])
        expect(Array.filter(Scene.lint(scene), (p) => p.code === "small-target" || p.code === "overlap"), `at ${width}`)
          .toEqual([])
        expect(problems, `at ${width}`).toEqual([])
        for (const n of scene.marks) {
          if (!isText(n) || n.role !== "note") continue
          const row = mark(scene, n.part ?? "")
          const note = Option.getOrUndefined(Array.findFirst(m.entries, (e) => `entries/${e.id}` === n.part))?.note
          expect(Array.join(n.lines, " "), `${n.part} at ${width}`).toBe(note)
          expect(n.x + Number.ReducerMax.combineAll(n.widths), `${n.part} at ${width}`).toBeLessThanOrEqual(scene.width)
          // Its row as tall as its lines.
          const tall = n.lines.length * n.font.size * (n.font.lineHeight ?? 1.25)
          expect(isRect(row) ? row.height : 0, `${n.part}'s row at ${width}`).toBeGreaterThanOrEqual(tall)
        }
      }
    }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)))
})
