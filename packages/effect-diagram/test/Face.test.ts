/** The default face draws what the library draws: every character of every guide example and corpus input. */
import { expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import type * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { all as types } from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
// The subset's character map, as bench/fonts.py writes it from fonts/geist-sub.woff2: the face every PNG draws in.
import { chars } from "../src/internal/scene/geist.ts"
import { files as platformFiles } from "./host.ts"

const CORPUS = new URL("./corpus/", import.meta.url)
/** The files the tests read, on the platform's file system. */
const disk = Layer.merge(platformFiles, Path.layer)
/** A corpus file: JSON, a list of Mermaid texts. */
const Json = Schema.fromJsonString(Schema.Unknown)
// A face draws nothing for these: zero-width marks and variation selectors.
const IGNORED = [[0x200b, 0x200f], [0x2060, 0x2064], [0xfe00, 0xfe0f], [0xfeff, 0xfeff]] as const
/** A character's code point. */
const code = (c: string) => Option.getOrElse(String.codePointAt(c, 0), () => 0)
const ignored = (c: string) =>
  Array.some(IGNORED, ([minimum, maximum]) => Number.between(code(c), { minimum, maximum }))

const scene = (drawn: Effect.Effect<Diagram.Drawn, never, Text.TextMetrics>): Effect.Effect<Scene.Scene> =>
  Effect.map(Effect.provideService(drawn, Text.TextMetrics, Text.metricsBuiltin), (d) => d.scene)

it.effect("the face has every character the guide examples and the corpus draw, but the ones Geist has no glyph for", () =>
  Effect.gen(function*() {
    const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
    const corpus = yield* path.fromFileUrl(CORPUS)
    const [have, lacking] = [new Set(chars), new Map<string, string>()]
    const look = (where: string, drawn: Scene.Scene) => {
      for (const mark of drawn.marks) {
        if (mark._tag !== "Text") continue
        for (const c of Array.join(mark.lines, "")) {
          if (!have.has(c) && !ignored(c) && !lacking.has(c)) lacking.set(c, where)
        }
      }
    }
    const all: ReadonlyArray<Diagram.Any> = Array.map(types, (codec) => codec.diagram)
    for (const diagram of all) {
      look(`${diagram.name}'s guide example`, yield* scene(Diagram.draw(diagram)(diagram.guide.example)))
    }
    let inputs = 0
    for (const file of Array.filter(yield* fs.readDirectory(corpus), (f) => String.endsWith(f, ".json")).sort()) {
      const texts = yield* Schema.decodeEffect(Json)(yield* fs.readFileString(path.join(corpus, file)))
      for (const [i, text] of (Array.isArray(texts) ? texts : []).entries()) {
        const read = typeof text === "string" ? Mermaid.read(types)(text) : undefined
        const diagram = read && Result.isSuccess(read)
          ? Option.getOrUndefined(Array.findFirst(all, (d) => d.name === read.success.type))
          : undefined
        if (read === undefined || Result.isFailure(read) || diagram === undefined) continue
        look(`${file} #${i}`, yield* scene(Diagram.drawUnknown(diagram)(read.success.model)))
        inputs++
      }
    }
    expect(inputs).toBeGreaterThan(500)
    // What is left, Geist 1.800 has no glyph for: the symbols and emoji authors wrote.
    expect(Record.fromEntries(lacking)).toEqual({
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
  }).pipe(Effect.provide(disk)))

/** The value of every string, template and regular expression literal in a module: its words, its comments left out. */
const literals = Effect.fnUntraced(function*(file: string) {
  // TypeScript 5.9's parser (the workspace's `typescript-5.9`, as bench/lib/ts.ts loads it): TypeScript 7 has no JS API.
  const path = new URL("../../../node_modules/typescript-5.9/lib/typescript.js", import.meta.url).pathname
  // oxlint-disable-next-line typescript/no-explicit-any -- the parser's types are not worth carrying for one walk
  const ts: any = (yield* Effect.promise(() => import(path))).default
  const out: Array<string> = []
  // oxlint-disable-next-line typescript/no-explicit-any -- as above
  const visit = (node: any): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isRegularExpressionLiteral(node)) {
      out.push(node.text)
    }
    node.forEachChild(visit)
  }
  const fs = yield* FileSystem.FileSystem
  visit(ts.createSourceFile(file, yield* fs.readFileString(file), ts.ScriptTarget.Latest, true))
  return Array.join(out, "")
})

it.effect("the face has every character a type writes of its own: its catalog words, markers and captions", () =>
  Effect.gen(function*() {
    // Every word a type writes, not its author, is a literal in the package's code: describe's nouns, a marker such as
    // railroad's visible space or quadrant's arrow on a one-ended axis, an axis caption. Only what the code reads or
    // says may lie outside the face, each named here with the modules that hold it.
    const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
    const SRC = yield* path.fromFileUrl(new URL("../src/", import.meta.url))
    const files = Array.filter(
      yield* fs.readDirectory(SRC, { recursive: true }),
      (f) => String.endsWith(f, ".ts")
    ).sort()
    const [have, outside] = [new Set(chars), new Map<string, Set<string>>()]
    for (const file of files) {
      for (const c of yield* literals(path.join(SRC, file))) {
        if (code(c) > 0x7e && !have.has(c) && !ignored(c)) {
          outside.set(c, (outside.get(c) ?? new Set()).add(file))
        }
      }
    }
    const said = (where: string) => (c: string) => [c, where] as const
    expect(Record.fromEntries(Array.map([...outside], ([c, where]) => [c, Array.join([...where], ", ")]))).toEqual(
      Record.fromEntries([
        // Said, never drawn: xychart's range problem and its code's summary (`±10³⁰⁰`); ± is a sequence entity too.
        ...Array.map(["³", "⁰"], said("types/xychart/index.ts, types/xychart/prep.ts")),
        said("types/sequence/mermaid.ts, types/xychart/index.ts, types/xychart/prep.ts")("±"),
        // Read, never drawn: treeView's Mermaid takes a tree drawn with box lines.
        ...Array.map(["└", "┗", "├", "┣", "─", "━", "│", "┃"], said("types/treeview/mermaid.ts")),
        // Read: an author's entity (`#hearts;`, `#check;`) becomes its character, the author's to draw, not the type's.
        ...Array.map(
          ["♥", "©", "®", "™", "°", "÷", "←", "↑", "↓", "↔", "•", "€", "£", "¥", "¢", "✓", "☆"],
          said("types/sequence/mermaid.ts")
        ),
        // Read: the ER reader's placeholders for quoted text, never drawn.
        ...Array.map(["", ""], said("types/er/mermaid.ts"))
      ])
    )
    // And every type's catalog words for its guide example, as its describe writes them.
    const all: ReadonlyArray<Diagram.Any> = Array.map(types, (codec) => codec.diagram)
    const words = Array.join(Array.map(all, (d) => Diagram.describe(d)(d.guide.example)), "")
    expect(Array.filter([...new Set(words)], (c) => !have.has(c) && !ignored(c) && c !== "\n")).toEqual([])
  }).pipe(Effect.provide(disk)))
