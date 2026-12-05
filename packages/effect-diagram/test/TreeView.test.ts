import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import type * as Scene from "effect-diagram/Scene"
import * as Scenes from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { TreeView } from "effect-diagram/types/treeview"
import type { Model_ as Model } from "effect-diagram/types/treeview"
import { mermaid } from "effect-diagram/types/treeview/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import docs from "./corpus/treeview-docs.json" with { type: "json" }

const read = (text: string) => Mermaid.read([mermaid])(text).pipe(Result.getOrThrow)
const model = (text: string) => read(text).model as Model
const draw = (m: Model, width = 1440) =>
  Effect.runSync(Diagram.draw(TreeView)(m, { width }).pipe(Effect.provide(Testing.fixedText())))
const mark = (scene: Scene.Scene, id: string) => scene.marks.find((m) => m.id === id)

describe("TreeView", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(TreeView)
      expect(results.map((r) => r.law)).toEqual([
        "roundTrip",
        "drawTotal",
        "fitSound",
        "patchInverse",
        "contrast",
        "layoutHonest",
        "nearStill"
      ])
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 13 examples", () =>
    Effect.gen(function*() {
      const examples = docs.map((text, i) => ({ name: `treeView #${i}`, text }))
      expect(yield* Testing.corpus(mermaid, examples)).toEqual({ law: "corpus", ok: true, held: 13, total: 13 })
    }))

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
    expect(boxed.entries.map((e) => e.parent)).toEqual([undefined, "src", "src", "lib", undefined])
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
    const { problems, text } = Mermaid.write(mermaid)(m)
    expect(problems).toEqual([])
    expect(text).toContain("treeView-beta\n  src/\n    \"a ## b\" :::hot ## see this\n  \"title x\"\n")
    expect(read(text).model).toEqual(m)
  })

  it("draws rows in order, each entry indented under its directory, directories bold, notes in a column", () => {
    const m = model(docs[1] ?? "")
    const { problems, scene } = draw(m)
    const at = (id: string) => scene.points[`entries/${id}`] ?? { x: NaN, y: NaN }
    const ids = m.entries.map((e) => e.id)
    ids.slice(1).forEach((id, i) => expect(at(id).y).toBeGreaterThan(at(ids[i] ?? "").y))
    const left = (id: string) => {
      const box = mark(scene, `entries/${id}`)
      return box?._tag === "Rect" ? box.x : NaN
    }
    expect(left("App.tsx")).toBeGreaterThan(left("src"))
    expect(left("index.ts")).toBe(left("App.tsx"))
    expect(left(".env")).toBe(left("src"))
    const label = mark(scene, "entries/src#label")
    expect(label?._tag === "Text" && label.font.weight).toBe(600)
    expect(mark(scene, "entries/App.tsx")?.paint?.fill).toBe("accentTint")
    const notes = scene.marks.filter((n) => n.role === "note")
    expect(notes.map((n) => n.part)).toEqual(["entries/App.tsx", "entries/index.ts", "entries/.env"])
    expect(new Set(notes.map((n) => n._tag === "Text" && n.x)).size).toBe(1)
    expect(scene.marks.filter((n) => n.role === "edge").map((n) => n.part)).toEqual([
      "entries/App.tsx",
      "entries/index.ts"
    ])
    expect(problems.filter((p) => p.code === "omitted").map((p) => [p.severity, p.at])).toEqual([
      ["warning", "/entries/App.tsx/icon"]
    ])
  })

  it("wraps each note in the room after the names, its row as tall, and keeps every row 24 px to press", () => {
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
        ...fhs.map(([dir, note]) => ({
          id: dir.replace(/\W/g, ""),
          name: dir,
          parent: "top",
          kind: "directory" as const,
          note
        })),
        ...under.map(([parent, dir, note]) => ({
          id: `${parent}-${dir}`,
          name: dir,
          parent,
          kind: "directory" as const,
          note
        }))
      ]
    }
    for (const width of [390, 1440]) {
      const { problems, scene } = Effect.runSync(
        Diagram.draw(TreeView)(m, { width }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
      )
      expect([scene.width <= width, scene.fit.scale], `at ${width}`).toEqual([true, 1])
      expect(Scenes.lint(scene).filter((p) => p.code === "small-target" || p.code === "overlap"), `at ${width}`)
        .toEqual([])
      expect(problems, `at ${width}`).toEqual([])
      for (const n of scene.marks) {
        if (n._tag !== "Text" || n.role !== "note") continue
        const row = mark(scene, n.part ?? "")
        const note = m.entries.find((e) => `entries/${e.id}` === n.part)?.note
        expect(n.lines.join(" "), `${n.part} at ${width}`).toBe(note)
        expect(n.x + Math.max(...n.widths), `${n.part} at ${width}`).toBeLessThanOrEqual(scene.width)
        // Its row as tall as its lines.
        const tall = n.lines.length * n.font.size * (n.font.lineHeight ?? 1.25)
        expect(row?._tag === "Rect" ? row.height : 0, `${n.part}'s row at ${width}`).toBeGreaterThanOrEqual(tall)
      }
    }
  })
})
