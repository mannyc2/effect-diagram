/** The default face draws what the library draws: every character of every guide example and corpus input. */
import { expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Png from "effect-diagram/Png"
import type * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { all as types } from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
// The subset's character map, as packages/text/scripts/fonts.py writes it from fonts/geist-sub.woff2: the face a page embeds.
import { chars } from "../../text/src/internal/scene/geist.ts"
import { files as platformFiles, rasterizer } from "./host.ts"
import { isText } from "./tags.ts"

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

const decodeJson = Schema.decodeEffect(Json)
/** What the face test reads of the package's package.json: the packages it depends on. */
const Manifest = Schema.fromJsonString(
  Schema.Struct({ dependencies: Schema.optional(Schema.Record(Schema.String, Schema.String)) })
)
const decodeManifest = Schema.decodeEffect(Manifest)

it.effect("the face has every character the guide examples and the corpus draw, but the ones Geist has no glyph for", () =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const corpus = path.join(import.meta.dirname, "corpus")
    const have = new Set(chars)
    const lacking = new Map<string, string>()
    const look = (where: string, drawn: Scene.Scene) => {
      for (const mark of drawn.marks) {
        if (!isText(mark)) continue
        for (const c of Array.join(mark.lines, "")) {
          if (!have.has(c) && !ignored(c) && !lacking.has(c)) lacking.set(c, where)
        }
      }
    }
    const all: ReadonlyArray<Diagram.Any> = Array.map(types, (codec) => codec.diagram)
    for (const diagram of all) {
      look(`${diagram.name}'s guide example`, yield* scene(Effect.orDie(Diagram.draw(diagram, diagram.guide.example))))
    }
    let inputs = 0
    for (const file of Array.filter(yield* fs.readDirectory(corpus), (f) => String.endsWith(f, ".json")).sort()) {
      const texts = yield* decodeJson(yield* fs.readFileString(path.join(corpus, file)))
      for (const [i, text] of (Array.isArray(texts) ? texts : []).entries()) {
        const read = typeof text === "string" ? Mermaid.read(types)(text) : undefined
        const diagram = read && Result.isSuccess(read)
          ? Option.getOrUndefined(Array.findFirst(all, (d) => d.name === read.success.type))
          : undefined
        if (read === undefined || Result.isFailure(read) || diagram === undefined) continue
        look(`${file} #${i}`, yield* scene(Diagram.drawUnknown(diagram, read.success.model)))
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
  const parser = (yield* Path.Path).join(import.meta.dirname, "../../../node_modules/typescript-5.9/lib/typescript.js")
  // oxlint-disable-next-line typescript/no-explicit-any -- the parser's types are not worth carrying for one walk
  const ts: any = (yield* Effect.promise(() => import(parser))).default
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
    // The library's code: this package's src/, and the src/ of each package of the workspace it depends on (a group of
    // docs/layout.md each, once the library is split into them), a file by its path under its src/.
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const here = path.join(import.meta.dirname, "..")
    const { dependencies = {} } = yield* decodeManifest(yield* fs.readFileString(path.join(here, "package.json")))
    const roots = Array.prepend(
      Array.map(
        Array.filter(Record.keys(dependencies), (name) => String.startsWith(name, "@effect-diagram/")),
        (name) => path.join(here, "..", String.replace(name, "@effect-diagram/", ""), "src")
      ),
      path.join(here, "src")
    )
    const listed = yield* Effect.forEach(
      roots,
      (root) =>
        Effect.map(
          fs.readDirectory(root, { recursive: true }),
          (found) => Array.map(Array.filter(found, (f) => String.endsWith(f, ".ts")), (f) => [root, f] as const)
        ),
      { concurrency: 1 }
    )
    const files = Array.sort(
      Array.flatten(listed),
      Order.mapInput(Order.String, ([, f]: readonly [string, string]) => f)
    )
    const have = new Set(chars)
    const outside = new Map<string, Set<string>>()
    for (const [root, file] of files) {
      for (const c of yield* literals(path.join(root, file))) {
        if (code(c) > 0x7e && !have.has(c) && !ignored(c)) {
          outside.set(c, (outside.get(c) ?? new Set()).add(file))
        }
      }
    }
    const said = (where: string) => (c: string) => [c, where] as const
    expect(Record.fromEntries(Array.map([...outside], ([c, where]) => [c, Array.join([...where], ", ")]))).toEqual(
      Record.fromEntries([
        // Said, never drawn: xychart's range problem and its code's summary (`±10³⁰⁰`); ± is a sequence entity too.
        ...Array.map(["³", "⁰"], said("types/xychart/draw.ts, types/xychart/index.ts")),
        said("internal/formats/mermaid/text.ts, types/xychart/draw.ts, types/xychart/index.ts")("±"),
        // Read, never drawn: treeView's Mermaid takes a tree drawn with box lines.
        ...Array.map(["└", "┗", "├", "┣", "─", "━", "│", "┃"], said("types/treeview/mermaid.ts")),
        // Read: an author's entity (`#hearts;`, `#check;`) becomes its character, the author's to draw, not the type's.
        ...Array.map(
          ["♥", "©", "®", "™", "°", "÷", "←", "↑", "↓", "↔", "•", "€", "£", "¥", "¢", "✓", "☆"],
          said("internal/formats/mermaid/text.ts")
        ),
        // Read: the marks a line of Chinese or Japanese may not start or end with, the author's to draw, not the type's.
        ...Array.map(
          Array.fromIterable("‘、。々〈〉《》「」『』【】・！（），．：；？"),
          said("internal/scene/text.ts")
        ),
        // Read: the ER reader's placeholders for quoted text, never drawn.
        ...Array.map(["", ""], said("types/er/mermaid.ts")),
        // Shown in the page's font, never drawn: the zoom HUD's button that zooms out (`effect-diagram/BoardView`).
        said("ui/board/plugins/zoomHud.ts")("−")
      ])
    )
    // And every type's catalog words for its guide example, as its describe writes them.
    const all: ReadonlyArray<Diagram.Any> = Array.map(types, (codec) => codec.diagram)
    const words = Array.join(Array.map(all, (d) => Diagram.describe(d, d.guide.example)), "")
    expect(Array.filter([...new Set(words)], (c) => !have.has(c) && !ignored(c) && c !== "\n")).toEqual([])
  }).pipe(Effect.provide(disk)))

/** A letter as a picture of its own, in the face a PNG draws in. */
const pictured = (letter: string, weight: number) =>
  Effect.flatMap(Png.Rasterizer, (png) =>
    png.rasterize(
      `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><text x="8" y="28" font-family="Geist ED" ` +
        `font-size="24" font-weight="${weight}">${letter}</text></svg>`,
      { scale: 1 }
    ))

// A page has other fonts for a letter the embedded face lacks. A PNG has none, and leaves the letter out.
it.effect("a PNG has the letters of Latin and Cyrillic writing, at each weight", () =>
  Effect.gen(function*() {
    for (const weight of [400, 500, 600]) {
      const blank = yield* pictured(" ", weight)
      const left = yield* Effect.filter(
        Array.fromIterable("aäßéñøœłčěğİűșЖяїґ€•"),
        (letter) => Effect.map(pictured(letter, weight), (png) => Array.every(blank, (byte, i) => byte === png[i])),
        { concurrency: 1 }
      )
      expect([weight, left]).toEqual([weight, []])
    }
  }).pipe(Effect.provide(rasterizer)))
