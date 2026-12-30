/**
 * What every type's surfaces say they are, so that no style has to guess. A surface says it by its colour's name where
 * that is one a style has a row for (`accent`, `subtle`, `categorical.0`), and by `made` where it is not: a chart's
 * first series, a tint of a section's colour, or a card in the canvas's colour. A colour an author gives says more than
 * either.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { files } from "./host.ts"

/** The colours of a look that say what a thing is, and not only how it is painted. */
const SAYS = new Set([
  "surface",
  "subtle",
  "muted",
  "accent",
  "accentTint",
  "danger",
  "dangerTint",
  "strong",
  "edge",
  "text2",
  ...Array.makeBy(8, (i) => `categorical.${i}`)
])

const filled = (paint: string | undefined): paint is string =>
  paint !== undefined && paint !== "none" && paint !== "transparent"

const isSurface = Predicate.or(Scene.isRect, Predicate.or(Scene.isEllipse, Scene.isPath))

/** What clears a space behind words, or is the inside of a ring or an open arrowhead. A box as big as words is a card. */
const isClear = (m: Scene.Mark): boolean =>
  m.role === "label" || (filled(m.paint?.stroke) && !(Scene.isRect(m) && m.width >= 30))

/** What a surface leaves a style to guess; nothing where it says what it is, by `made` or by its colour's name. */
const guessed = (palette: Scene.Scene["palette"], m: Scene.Mark): string | undefined => {
  const { made, paint: { fill, opacity, stroke = "none" } = {} } = m
  if (!isSurface(m) || !filled(fill) || opacity === 0 || made?.tone !== undefined) return undefined
  // Only what clears a space for words is made of nothing, and what says it is made of something names it as a look does.
  if (made?.of === "none") return fill === "canvas" ? undefined : `${fill}, made of none`
  if (made?.of !== undefined) return SAYS.has(made.of) ? undefined : `made of ${made.of}`
  const of = fill
  if (of === "canvas") return isClear(m) ? undefined : "a box in the canvas's colour"
  // A thing of a category, with only its border in the category's colour.
  if (stroke !== fill && String.startsWith("categorical")(stroke)) return `${of} in ${stroke}`
  // A colour an author picked is no name of the drawing's.
  return SAYS.has(of) || !Record.has(palette, of) ? undefined : of
}

const texts = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(Schema.String)))

/** What a type is drawn with, and the files of its texts. */
const layers = Layer.mergeAll(
  files,
  Path.layer,
  Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin))
)

/** The type's example, and every text of Mermaid's own docs for it. */
const modelsOf = Effect.fnUntraced(function*(folder: Types.Folder) {
  const codec: Mermaid.Codec<any> = Types.byFolder[folder].mermaid
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(import.meta.dirname, "corpus", `${folder === "gitgraph" ? "git" : folder}-docs.json`)
  const docs = yield* texts(yield* fs.readFileString(file))
  return [
    codec.diagram.guide.example,
    ...Array.map(Array.getSuccesses(Array.map(docs, (text) => Mermaid.read([codec])(text))), ({ model }) => model)
  ]
})

/** What each mark says it is made of, by its id. */
type Said = Readonly<Record<string, string>>
const saidOf = ({ marks }: Scene.Scene): Said =>
  Record.fromEntries(Array.flatMap(marks, ({ id, made }) => (made?.of === undefined ? [] : [[id, made.of] as const])))

/** The things of a chart, each on all of its marks, as its categories in order. */
const inOrder = (things: ReadonlyArray<string>, marks: ReadonlyArray<string>): Said =>
  Record.fromEntries(
    Array.flatMap(things, (id, i) => Array.map(marks, (mark) => [`${id}${mark}`, `categorical.${i}`] as const))
  )

/** What a type's own example says beside its colours' names, worked by hand from the example; the other types say none. */
const EXAMPLES: Partial<Record<Types.Folder, Said>> = {
  cynefin: { "items/probe": "surface", "moves/codified#back": "surface" },
  journey: { "sections/work#box": "categorical.0", "tasks/#0#box": "categorical.0", "tasks/#1#box": "categorical.0" },
  kanban: { "cards/docs#priority": "danger" },
  // Leaves, which are words with no box.
  mindmap: { "nodes/hire": "none", "nodes/budget": "none" },
  pie: inOrder(["slices/Dogs", "slices/Cats", "slices/Rats"], ["", "#swatch"]),
  radar: inOrder(["curves/alice", "curves/bob"], ["", "#outline", "#swatch"]),
  // A flow is of what it comes from.
  sankey: {
    ...inOrder(["nodes/Coal", "nodes/Gas", "nodes/Power", "nodes/Homes", "nodes/Losses"], [""]),
    ...inOrder(["links/Coal->Power", "links/Gas->Power", "links/Power->Homes"], [""]),
    "links/Power->Losses": "categorical.2"
  },
  sequence: { "steps/#4": "surface" },
  // 2004 is in no section.
  timeline: {
    "sections/early#box": "categorical.0",
    "periods/#0#box": "categorical.0",
    "periods/#0#events/0#box": "surface",
    "periods/#1#box": "surface",
    "periods/#1#events/0#box": "surface",
    "periods/#1#events/1#box": "surface"
  },
  // By branch: both are of operations, and marketing is a branch of its own.
  treemap: {
    "nodes/salaries": "categorical.0",
    "nodes/equipment": "categorical.0",
    "nodes/marketing": "categorical.1"
  },
  treeview: { "entries/src": "none", "entries/index.ts": "none", "entries/package.json": "none" },
  venn: inOrder(["sets/Desirable", "sets/Feasible", "sets/Viable"], ["", "#outline"]),
  xychart: inOrder(["series/#0#swatch", "series/#1#swatch"], [""])
}
/** The marks of an XY chart's two series: bars, then a line with its dots. */
const PLOTTED: Said = {
  ...Record.fromEntries(Array.map(["Q1", "Q2", "Q3"], (at) => [`rows/${at}#0`, "categorical.0"] as const)),
  ...Record.fromEntries(Array.map(["Q1", "Q2", "Q3"], (at) => [`rows/${at}#1`, "categorical.1"] as const)),
  "series/#1": "categorical.1"
}

/** What no example has, as Mermaid writes it, and what one mark of it is. */
const MORE: ReadonlyArray<readonly [what: string, folder: Types.Folder, text: string, id: string, of: string]> = [
  [
    "a gantt task that is done",
    "gantt",
    "gantt\n dateFormat YYYY-MM-DD\n Old :done, old, 2026-01-05, 3d\n New :new, 2026-01-08, 3d",
    "tasks/old#bar",
    "muted"
  ],
  [
    "a band of a sequence",
    "sequence",
    "sequenceDiagram\n rect rgb(200, 220, 240)\n A->>B: hi\n end",
    "steps/rect1",
    "accentTint"
  ],
  ["the third branch of a treemap", "treemap", "treemap-beta\n\"a\": 1\n\"b\": 1\n\"c\": 1", "nodes/c", "categorical.2"]
]

const YELLOW = "#ffcc00"
/** The standard look, with every shape and line of every part in a colour an author picked. */
const painted = Look.merge(Look.standard, { rules: [Look.rule({}, { fill: YELLOW, stroke: YELLOW })] })

describe("what a type's surfaces say they are", () => {
  it.effect.each(Types.folders)("%s leaves no style to guess", (folder) =>
    Effect.gen(function*() {
      const { diagram } = Types.byFolder[folder].mermaid as Mermaid.Codec<any>
      const models = yield* modelsOf(folder)
      expect(models.length).toBeGreaterThan(1)
      const left = yield* Effect.forEach(models, (model) =>
        Effect.map(Diagram.drawTotal(diagram, model), ({ scene }) =>
          Array.filterMap(scene.marks, (m) => {
            const of = guessed(scene.palette, m)
            return of === undefined ? Result.failVoid : Result.succeed(`${m.id}: ${of}`)
          })), { concurrency: 1 })
      expect(Array.dedupe(Array.flatten(left))).toEqual([])
    }).pipe(Effect.provide(layers)))

  it.effect.each(Types.folders)(
    "%s says of its own example what its colours do not",
    (folder) =>
      Effect.gen(function*() {
        const { diagram } = Types.byFolder[folder].mermaid as Mermaid.Codec<any>
        const { scene } = yield* Diagram.drawTotal(diagram, diagram.guide.example)
        expect(saidOf(scene)).toEqual({ ...EXAMPLES[folder], ...(folder === "xychart" && PLOTTED) })
      }).pipe(Effect.provide(layers))
  )

  it.effect.each(MORE)("says what %s is", ([, folder, text, id, of]) =>
    Effect.gen(function*() {
      const { diagram, model } = yield* Effect.fromResult(Mermaid.read([Types.byFolder[folder].mermaid])(text))
      const { scene } = yield* Diagram.drawTotal(diagram, model)
      expect(saidOf(scene)).toMatchObject({ [id]: of })
    }).pipe(Effect.provide(layers)))

  it.effect.each(Types.folders)("%s says nothing of what an author gave a colour", (folder) =>
    Effect.gen(function*() {
      const { diagram } = Types.byFolder[folder].mermaid as Mermaid.Codec<any>
      const left = yield* Effect.forEach(yield* modelsOf(folder), (model) =>
        Effect.map(Diagram.drawTotal(diagram, model), ({ scene }) =>
          Array.flatMap(scene.marks, ({ id, made, paint }) =>
            made !== undefined && (filled(paint?.fill) ? paint.fill : paint?.stroke) === YELLOW
              ? [`${id}: ${made.of}`]
              : [])), { concurrency: 1 })
      expect(Array.dedupe(Array.flatten(left))).toEqual([])
    }).pipe(Effect.provideService(Look.Current, painted), Effect.provide(layers)))
})
