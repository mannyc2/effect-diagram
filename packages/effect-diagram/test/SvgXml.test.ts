/**
 * The SVG as XML: every corpus drawing, plain, with literal colours and standing alone, decodes with
 * `effect/encoding/Xml` (well-formed, namespaces declared, no attribute twice, no undefined entity); its ids are
 * unique; and every reference the writer makes (`url(#…)`, `href="#…"`, `aria-labelledby`) names one of them. Then
 * the same for scenes and flowcharts whose strings are random, and a random scene's strings read back as XML reads
 * them. A repo test, not a law: it checks the writer.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Xml from "effect/encoding/Xml"
import * as FileSystem from "effect/FileSystem"
import * as Formatter from "effect/Formatter"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { files } from "./host.ts"

/** A corpus file: a list of Mermaid texts. */
const CorpusFile = Schema.fromJsonString(Schema.Array(Schema.String))

const decodeCorpusFile = Schema.decodeEffect(CorpusFile)

/** Each Mermaid text of the corpus, named by its file and index. */
const corpus: Effect.Effect<ReadonlyArray<readonly [string, string]>> = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = path.join(import.meta.dirname, "corpus")
  const names = Array.filter(yield* fs.readDirectory(dir), (name) => /-(docs|real)\.json$/.test(name)).sort()
  const each = yield* Effect.forEach(
    names,
    (name) =>
      Effect.map(
        Effect.flatMap(fs.readFileString(path.join(dir, name)), decodeCorpusFile),
        (texts) => Array.map(texts, (text, i) => [`${String.replace(name, /\.json$/, "")}[${i}]`, text] as const)
      ),
    { concurrency: 1 }
  )
  return Array.flatten(each)
}).pipe(Effect.orDie, Effect.provide(Layer.merge(files, Path.layer)))
const byName = new Map(Array.map(Types.all, (codec) => [codec.diagram.name, codec.diagram] as const))
const services = Layer.mergeAll(Layer.succeed(Text.TextMetrics, Text.metricsBuiltin), Text.layerFontsBuiltin)

type Events = ReadonlyArray<Xml.Event>

/** What XML reads: an element opened, one closed, text between. */
const { $is: xmlIs } = /*#__PURE__*/ Data.taggedEnum<Xml.Event>()
const isStart = /*#__PURE__*/ xmlIs("StartElement")
const isEnd = /*#__PURE__*/ xmlIs("EndElement")
const isWords = /*#__PURE__*/ xmlIs("Text")

/** A self-contained drawing holds each font as one data URL inside `<style>`: one token, past the default limit. */
const decode = (svg: string) =>
  Stream.make(svg).pipe(
    Stream.pipeThroughChannel(Xml.decodeString({ maxTokenSize: 64 * 1024 * 1024, namespaces: "strict" })),
    Stream.runCollect
  )

/** A `url(#…)`; one that follows `src:` is a font file's own address. */
const URL_REF = /(src:)?url\(\s*["']?#([^"')\s]*)["']?\s*\)/g

/**
 * What a decoded drawing gets wrong: ids written twice, and references the writer makes that name no id. The author's
 * own addresses, a link's, a picture's and a font file's, are left alone (a link's `#…` is the page's anchor); every
 * other `href="#…"`, each `url(#…)` in attributes and stylesheets, and each id in `aria-labelledby` and
 * `aria-describedby` must name an element of the drawing.
 */
const dangling = (events: Events): ReadonlyArray<string> => {
  const ids = new Map<string, number>()
  const refs: Array<readonly [string, string]> = []
  const open: Array<string> = []
  const urls = (where: string, value: string) => {
    for (const m of String.matchAll(value, URL_REF)) if (m[1] === undefined) refs.push([where, m[2] ?? ""])
  }
  const attribute = (name: string, k: string, v: string) => {
    const where = `<${name} ${k}>`
    if (k === "id") ids.set(v, (ids.get(v) ?? 0) + 1)
    if ((k === "href" || k === "xlink:href") && name !== "a" && name !== "image" && String.startsWith(v, "#")) {
      refs.push([where, String.slice(v, 1)])
    }
    if (k === "aria-labelledby" || k === "aria-describedby") {
      for (const id of Array.filter(String.split(v, /\s+/), (t) => t !== "")) refs.push([where, id])
    }
    urls(where, v)
  }
  for (const e of events) {
    if (isStart(e)) {
      open.push(e.name)
      for (const [k, v] of Record.toEntries(e.attributes)) attribute(e.name, k, v)
    } else if (isEnd(e)) open.pop()
    else if (isWords(e) && open.at(-1) === "style") urls("<style>", e.text)
  }
  return [
    ...Array.map(Array.filter([...ids], ([, n]) => n > 1), ([id, n]) => `id ${Formatter.format(id)} ${n} times`),
    ...Array.map(
      Array.filter(refs, ([, id]) => !ids.has(id)),
      ([where, id]) => `${where} names ${Formatter.format(id)}, no element`
    )
  ]
}

/** What one SVG text gets wrong: why it does not decode, with the text around the place; else what `dangling` finds. */
const faultsOf = (svg: string) =>
  Effect.map(Effect.result(decode(svg)), (events) => {
    if (Result.isSuccess(events)) return dangling(events.success)
    const { column = 1, line = 1, message } = events.failure
    const at = String.split(svg, /\r\n|\r|\n/)[line - 1] ?? ""
    return [`${message} near ${Formatter.format(String.slice(at, Math.max(0, column - 61), column + 59))}`]
  })

/** A grain tile, so the literal text also repeats one (`<feImage href="#…">`) instead of computing noise. */
const TILE = "data:image/png;base64,iVBORw0KGgo="

/** What a scene's three texts get wrong: plain, with literal colours in dark, and standing alone. */
const faults = (scene: Scene.Scene, idPrefix?: string) =>
  Effect.gen(function*() {
    const svgs = {
      plain: Svg.write(scene, { idPrefix }),
      literal: Svg.write(scene, { colorMode: "literal", scheme: "dark", idPrefix, noise: () => TILE }),
      standalone: yield* Svg.writeSelfContained(scene, { idPrefix })
    }
    const found: Array<string> = []
    for (const [how, svg] of Record.toEntries(svgs)) {
      found.push(...Array.map(yield* faultsOf(svg), (f) => `${how}: ${f}`))
    }
    return found
  })

/** A corpus text drawn and checked: what its texts get wrong, each said with the text's name. */
const checked = (name: string, text: string, options: Diagram.DrawOptions = {}) =>
  Effect.gen(function*() {
    const read = Mermaid.read(Types.all)(text)
    const diagram = Result.isSuccess(read) ? byName.get(read.success.type) : undefined
    if (diagram === undefined || Result.isFailure(read)) return [`${name}: not read`]
    const { scene } = yield* Diagram.drawUnknown(diagram, read.success.model, options)
    return Array.map(yield* faults(scene), (f) => `${name} ${f}`)
  })

/** A look that puts the look's gradients, patterns, effects and blends on every kind of part. */
const dressed = Look.merge(Look.standard, {
  defs: {
    fills: {
      sky: {
        _tag: "LinearGradient",
        angle: 90,
        stops: [{ offset: 0, color: "accent" }, { offset: 1, color: "surface", opacity: 0.5 }]
      },
      dots: { _tag: "Pattern", kind: "dots", size: 8, color: "text" }
    }
  },
  rules: [
    { when: { role: "node" }, set: { fill: "sky", effect: ["shadow-sm", "grain-paper"], blend: "multiply" } },
    { when: { role: "series" }, set: { fill: "dots", effect: "glow-accent" } },
    { when: { role: "edge" }, set: { effect: "glow-accent" } },
    { when: { role: "group" }, set: { fill: "dots", effect: "sticker" } },
    { when: { role: "lane" }, set: { effect: "shadow-hard", blend: "screen" } }
  ]
})

/** The strings of a scene, every one random: what the writer puts in ids, attributes, text and stylesheets. */
const Words = Schema.Struct({
  prefix: Schema.String,
  title: Schema.String,
  description: Schema.String,
  id: Schema.String,
  label: Schema.String,
  link: Schema.String,
  text: Schema.String,
  group: Schema.String,
  layer: Schema.String,
  fill: Schema.String,
  effect: Schema.String,
  token: Schema.String,
  colour: Schema.String,
  family: Schema.String,
  source: Schema.String,
  image: Schema.String,
  icon: Schema.String
})
type Words = typeof Words.Type

/** A scene of every kind of mark, clipped, grouped, linked and painted with defs, named and labelled by `w`. */
const sceneOf = (w: Words): Scene.Scene => ({
  ...Scene.empty(200, 120),
  type: w.token,
  title: w.title,
  description: w.description,
  palette: { [w.token]: { light: w.colour, dark: w.colour }, text: { light: "#111111", dark: "#eeeeee" } },
  defs: {
    fills: {
      [w.fill]: {
        _tag: "LinearGradient",
        angle: 0,
        stops: [{ offset: 0, color: w.token }, { offset: 1, color: w.colour }]
      }
    },
    effects: {
      [w.effect]: { _tag: "Shadow", dx: 0, dy: 2, blur: 4, color: w.token },
      grain: { _tag: "Grain", amount: 0.2, seed: 3, color: w.colour }
    }
  },
  groups: [{
    id: w.group,
    opacity: 0.5,
    transform: [1, 0, 0, 1, 10, 0],
    clip: { _tag: "Ellipse", cx: 50, cy: 50, rx: 40, ry: 30 },
    effect: w.effect,
    blend: "screen"
  }],
  marks: [
    {
      _tag: "Rect",
      id: w.id,
      part: w.id,
      role: "node",
      label: w.label,
      link: w.link,
      group: w.group,
      layer: w.layer,
      class: w.token,
      x: 10,
      y: 10,
      width: 60,
      height: 40,
      paint: { fill: w.fill, stroke: w.token, effect: [w.effect, "grain"], blend: "multiply" },
      clip: { _tag: "Rect", x: 12, y: 12, width: 50, height: 30, radius: 4 }
    },
    {
      _tag: "Text",
      id: `${w.id}#label`,
      part: w.id,
      role: "label",
      label: w.label,
      link: w.link,
      layer: w.layer,
      x: 20,
      y: 30,
      lines: [w.text, w.label],
      widths: [40, 40],
      font: { family: w.family, size: 14, src: w.source },
      anchor: "middle",
      paint: { fill: w.token, effect: w.effect }
    },
    {
      _tag: "Image",
      id: `${w.id}#image`,
      role: "node",
      label: w.label,
      x: 100,
      y: 10,
      width: 40,
      height: 40,
      href: w.image,
      alt: w.label,
      fit: "cover",
      radius: 6
    },
    {
      _tag: "Image",
      id: `${w.id}#data`,
      role: "node",
      x: 100,
      y: 60,
      width: 40,
      height: 40,
      href: TILE,
      alt: w.description,
      fit: "cover",
      radius: 6
    },
    { _tag: "Icon", id: `${w.id}#icon`, role: "node", label: w.label, x: 150, y: 10, size: 16, name: w.icon },
    {
      _tag: "Path",
      id: `${w.id}#line`,
      part: w.id,
      role: "edge",
      link: w.link,
      outline: Scene.cubicOutline([{ points: [0, 0, 50, 50, 80, 20], closed: false }]),
      paint: { stroke: w.colour, effect: w.effect }
    },
    { _tag: "Ellipse", id: `${w.id}#dot`, role: "node", cx: 20, cy: 90, rx: 10, ry: 10, paint: { fill: w.colour } }
  ]
})

/** Holds when nothing is found; fails with what is, so a check shrinks to the smallest input that still has it. */
const none = (found: ReadonlyArray<string>) => found.length === 0 ? Effect.succeed(true) : Effect.fail(found)

/** What XML 1.0 cannot hold: C0 controls but tab, LF and CR; U+FFFE and U+FFFF; a lone surrogate. */
const NOT_XML = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu

/**
 * A string as XML reads it back from the writer's text: what XML cannot hold dropped, and the rest as it was. The
 * writer escapes a CR (`&#13;`), which XML would read as LF, and in an attribute a tab and an LF too (`&#9;`, `&#10;`),
 * which it would read as spaces.
 */
const readBack = (s: string): string => String.replace(s, NOT_XML, "")

/** A line's spaces as they are drawn: a run of them as no-break ones, a tab as four. */
const spaced = (line: string): string => String.replace(String.replaceAll(line, "\t", "    "), /\u00a0/g, " ")

/** What a decoded text says: its title, its description, each line of text, and each mark's `data-mark`. */
const said = (events: Events) => {
  const out = {
    title: "",
    description: "",
    lines: new globalThis.Array<string>(),
    marks: new globalThis.Array<string>()
  }
  const open: Array<string> = []
  for (const e of events) {
    if (isStart(e)) {
      open.push(e.name)
      const mark = e.attributes["data-mark"]
      if (mark !== undefined) out.marks.push(mark)
    } else if (isEnd(e)) open.pop()
    else if (isWords(e) && open.at(-1) === "title") out.title += e.text
    else if (isWords(e) && open.at(-1) === "desc") out.description += e.text
    else if (isWords(e) && open.at(-1) === "tspan") out.lines.push(spaced(e.text))
  }
  return out
}

/**
 * Where a random scene's plain text does not say back its title, description, lines and mark ids. A text that does
 * not decode says nothing here: `faults` says why.
 */
const misread = (w: Words) =>
  Effect.map(Effect.result(decode(Svg.write(sceneOf(w), { idPrefix: w.prefix }))), (events): ReadonlyArray<string> => {
    if (Result.isFailure(events)) return []
    const ids = [w.id, ...Array.map(["label", "image", "data", "icon", "line", "dot"], (s) => `${w.id}#${s}`)]
    const want = {
      title: readBack(w.title || w.token),
      description: readBack(w.description),
      lines: Array.filter(Array.map([w.text, w.label], (line) => spaced(readBack(line))), (line) => line !== ""),
      marks: Array.map(ids, (id) => readBack(id)).sort()
    }
    const got = said(events.success)
    return Array.flatMap(["title", "description", "lines", "marks"] as const, (k) => {
      const a = Formatter.format(k === "marks" ? [...got.marks].sort() : got[k])
      const b = Formatter.format(want[k])
      return a === b ? [] : [`${k} reads ${a}, not ${b}`]
    })
  })

describe("Svg as XML", () => {
  it.effect("finds what it looks for: text that is not XML, an id twice, a reference to nothing", () =>
    Effect.gen(function*() {
      const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`
      expect(yield* faultsOf(svg(`<rect id="a"/><rect id="b" aria-labelledby="a"/><g filter="url(#b)"/>`)))
        .toEqual([])
      expect(
        yield* faultsOf(svg(
          `<rect id="a"/><rect id="a"/><use href="#b"/><g filter="url(#c)"/><style>.x{fill:url(#d)}`
            + `@font-face{src:url("#e")}</style><a href="#f"/><image href="#g"/><g aria-labelledby="a h"/>`
        ))
      ).toEqual([
        "id \"a\" 2 times",
        "<use href> names \"b\", no element",
        "<g filter> names \"c\", no element",
        "<style> names \"d\", no element",
        "<g aria-labelledby> names \"h\", no element"
      ])
      for (const bad of [`<rect x="1" x="2"/>`, `<text>&nbsp;</text>`, `<use xlink:href="#a"/>`, `<g>`]) {
        expect([bad, (yield* faultsOf(svg(bad))).length]).toEqual([bad, 1])
      }
    }))

  it.effect("every corpus drawing decodes, plain, literal and standing alone: unique ids, references resolved", () =>
    Effect.gen(function*() {
      const texts = yield* corpus
      expect(texts.length).toBeGreaterThan(400)
      const found = yield* Effect.forEach(texts, ([name, text]) => checked(name, text), { concurrency: 1 })
      expect(found.flat()).toEqual([])
    }).pipe(Effect.provide(services)))

  it.effect("so does each type's first corpus drawing in a look that paints its parts with defs, effects and blends", () =>
    Effect.gen(function*() {
      const firsts = Array.filter(yield* corpus, ([name]) => String.endsWith(name, "[0]"))
      const found = yield* Effect.forEach(firsts, ([name, text]) => checked(name, text, { look: dressed }), {
        concurrency: 1
      })
      expect(found.flat()).toEqual([])
    }).pipe(Effect.provide(services)))

  it.effect("so does a scene whose every string is random, and it reads its title, lines and ids back", () =>
    Effect.gen(function*() {
      const result = yield* Arbitrary.checkEffect(
        Arbitrary.schema(Words),
        (w) =>
          Effect.flatMap(
            faults(sceneOf(w), w.prefix),
            (wrong) => Effect.flatMap(misread(w), (misreads) => none([...wrong, ...misreads]))
          ),
        { runs: 200, seed: 1, size: 8 }
      )
      // The shrunk input, why, and the replay token, when it fails.
      expect(Arbitrary.formatCheckFailure(result)).toBeUndefined()
    }).pipe(Effect.provide(services)))

  it.effect("keeps the writer's own ids apart from a mark's, whatever the mark is called", () =>
    Effect.gen(function*() {
      const grain = { _tag: "Grain", amount: 0.3, size: 2, seed: 7 } as const
      const sky = {
        _tag: "LinearGradient",
        angle: 90,
        stops: [{ offset: 0, color: "accent" }, { offset: 1, color: "surface" }]
      } as const
      const rect = (id: string, paint: Scene.Paint): Scene.Mark => ({
        _tag: "Rect",
        id,
        role: "node",
        x: 10,
        y: 10,
        width: 50,
        height: 50,
        paint
      })
      const scene = (ids: ReadonlyArray<string>): Scene.Scene => ({
        ...Scene.overlay(Scene.empty(100, 100), [
          rect("grainy", { fill: "sky", effect: "grain" }),
          ...Array.map(ids, (id) => rect(id, { fill: "#888" }))
        ]),
        defs: { fills: { sky }, effects: { grain } }
      })
      // The ids the writer makes for its gradient and grain, and marks called by each of them.
      const made = Array.map([
        ...String.matchAll(Svg.write(scene([]), { idPrefix: "", noise: () => TILE }), / id="([^"]+)"/g)
      ], (m) => m[1] ?? "")
      const named = Array.map(
        Array.filter(made, (id) => !String.startsWith(id, "grainy")),
        (id) => String.replace(id, /^:/, "")
      )
      expect(named.length).toBeGreaterThan(2)
      expect(named).toEqual(expect.arrayContaining(["title", expect.stringMatching(/^fx-/)]))
      expect(yield* faults(scene(named), "")).toEqual([])
      expect(yield* faults(scene(named), "p-")).toEqual([])
    }).pipe(Effect.provide(services)))

  it.effect("so do random flowcharts: random ids, labels, links, titles, descriptions and looks", () =>
    Effect.gen(function*() {
      const result = yield* Arbitrary.checkEffect(
        Arbitrary.all([Testing.arbitrary(Flowchart), Arbitrary.schema(Schema.String)]),
        ([model, prefix]) =>
          Effect.flatMap(
            Diagram.draw(Flowchart, model, {}),
            ({ scene }) => Effect.flatMap(faults(scene, prefix), none)
          ),
        { runs: 100, seed: 1, size: 8 }
      )
      expect(Arbitrary.formatCheckFailure(result)).toBeUndefined()
    }).pipe(Effect.provide(services)))
})
