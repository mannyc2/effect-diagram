/** The default face draws what the library draws: every character of every guide example and corpus input. */
import { expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import type * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { all as types } from "effect-diagram/Types"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as fs from "node:fs"
// The subset's character map, as bench/fonts.py writes it from fonts/geist-sub.woff2: the face every PNG draws in.
import { chars } from "../src/internal/scene/geist.ts"

const CORPUS = new URL("./corpus/", import.meta.url)
// A face draws nothing for these: zero-width marks and variation selectors.
const IGNORED = [[0x200b, 0x200f], [0x2060, 0x2064], [0xfe00, 0xfe0f], [0xfeff, 0xfeff]] as const
const ignored = (c: string) =>
  IGNORED.some(([low, high]) => (c.codePointAt(0) ?? 0) >= low && (c.codePointAt(0) ?? 0) <= high)

const scene = (drawn: Effect.Effect<Diagram.Drawn, never, Text.TextMetrics>): Scene.Scene =>
  Effect.runSync(Effect.provideService(drawn, Text.TextMetrics, Text.metricsBuiltin)).scene

it("the face has every character the guide examples and the corpus draw, but the ones Geist has no glyph for", () => {
  const [have, lacking] = [new Set(chars), new Map<string, string>()]
  const look = (where: string, drawn: Scene.Scene) => {
    for (const mark of drawn.marks) {
      if (mark._tag !== "Text") continue
      for (const c of mark.lines.join("")) {
        if (!have.has(c) && !ignored(c) && !lacking.has(c)) lacking.set(c, where)
      }
    }
  }
  const all: ReadonlyArray<Diagram.Any> = types.map((codec) => codec.diagram)
  for (const diagram of all) {
    look(`${diagram.name}'s guide example`, scene(Diagram.draw(diagram)(diagram.guide.example)))
  }
  let inputs = 0
  for (const file of fs.readdirSync(CORPUS).filter((f) => f.endsWith(".json")).sort()) {
    const texts: unknown = JSON.parse(fs.readFileSync(new URL(file, CORPUS), "utf8"))
    for (const [i, text] of (Array.isArray(texts) ? texts : []).entries()) {
      const read = typeof text === "string" ? Mermaid.read(types)(text) : undefined
      const diagram = read && Result.isSuccess(read) ? all.find((d) => d.name === read.success.type) : undefined
      if (read === undefined || Result.isFailure(read) || diagram === undefined) continue
      look(`${file} #${i}`, scene(Diagram.drawUnknown(diagram)(read.success.model)))
      inputs++
    }
  }
  expect(inputs).toBeGreaterThan(500)
  // What is left, Geist 1.800 has no glyph for: the symbols and emoji authors wrote.
  expect(Object.fromEntries(lacking)).toEqual({
    "♥": "flowchart-docs.json #95",
    "❤": "er-docs.json #4",
    "⚙": "treeview-docs.json #11",
    "🎨": "treeview-docs.json #11",
    "📝": "treeview-docs.json #11",
    "📦": "treeview-docs.json #11",
    "🚀": "treeview-docs.json #11",
    "🛠": "treeview-docs.json #11",
    "🧪": "treeview-docs.json #11",
    "🤓": "mindmap-docs.json #12"
  })
})

/** The value of every string, template and regular expression literal in a module: its words, its comments left out. */
const literals = async (file: string): Promise<string> => {
  // TypeScript 5.9's parser (the workspace's `typescript-5.9`, as bench/lib/ts.ts loads it): TypeScript 7 has no JS API.
  const path = new URL("../../../node_modules/typescript-5.9/lib/typescript.js", import.meta.url).pathname
  // oxlint-disable-next-line typescript/no-explicit-any -- the parser's types are not worth carrying for one walk
  const ts: any = (await import(path)).default
  const out: Array<string> = []
  // oxlint-disable-next-line typescript/no-explicit-any -- as above
  const visit = (node: any): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isRegularExpressionLiteral(node)) {
      out.push(node.text)
    }
    node.forEachChild(visit)
  }
  visit(ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true))
  return out.join("")
}

it("the face has every character a type writes of its own: its catalog words, markers and captions", async () => {
  // Every word a type writes, not its author, is a literal in the package's code: describe's nouns, a marker such as
  // railroad's visible space or quadrant's arrow on a one-ended axis, an axis caption. Only what the code reads or says
  // may lie outside the face, each named here with the modules that hold it.
  const SRC = new URL("../src/", import.meta.url)
  const files = fs.readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).sort()
  const [have, outside] = [new Set(chars), new Map<string, Set<string>>()]
  for (const file of files) {
    for (const c of await literals(new URL(file, SRC).pathname)) {
      if ((c.codePointAt(0) ?? 0) > 0x7e && !have.has(c) && !ignored(c)) {
        outside.set(c, (outside.get(c) ?? new Set()).add(file))
      }
    }
  }
  const said = (where: string) => (c: string) => [c, where] as const
  expect(Object.fromEntries([...outside].map(([c, where]) => [c, [...where].join(", ")]))).toEqual(Object.fromEntries([
    // Said, never drawn: xychart's range problem and its code's summary (`±10³⁰⁰`); ± is a sequence entity too.
    ...["³", "⁰"].map(said("types/xychart/index.ts, types/xychart/layout.ts")),
    said("types/sequence/mermaid.ts, types/xychart/index.ts, types/xychart/layout.ts")("±"),
    // Read, never drawn: treeView's Mermaid takes a tree drawn with box lines.
    ...["└", "┗", "├", "┣", "─", "━", "│", "┃"].map(said("types/treeview/mermaid.ts")),
    // Read: an author's entity (`#hearts;`, `#check;`) becomes its character, the author's to draw, not the type's.
    ...["♥", "©", "®", "™", "°", "÷", "←", "↑", "↓", "↔", "•", "€", "£", "¥", "¢", "✓", "☆"].map(
      said("types/sequence/mermaid.ts")
    ),
    // Read: the ER reader's placeholders for quoted text, never drawn.
    ...["\ue000", "\ue001"].map(said("types/er/mermaid.ts"))
  ]))
  // And every type's catalog words for its guide example, as its describe writes them.
  const all: ReadonlyArray<Diagram.Any> = types.map((codec) => codec.diagram)
  const words = all.map((d) => Diagram.describe(d)(d.guide.example)).join("")
  expect([...new Set(words)].filter((c) => !have.has(c) && !ignored(c) && c !== "\n")).toEqual([])
})
