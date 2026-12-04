/** The default face draws what the library draws: every character of every guide example and corpus input. */
import { expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import type * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as fs from "node:fs"
import { types } from "../bin/types.ts"
// The subset's character map, as bench/fonts.py writes it from fonts/geist-sub.woff2: the face every PNG draws in.
import { chars } from "../src/internal/geist.ts"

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
  // What is left, Geist 1.800 has no glyph for: railroad's visible space, and the symbols and emoji authors wrote.
  expect(Object.fromEntries(lacking)).toEqual({
    "␣": "railroad-docs.json #2",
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
