/**
 * The SVG as XML: every corpus drawing, plain, with literal colours and standing alone, decodes with
 * `effect/encoding/Xml` (well-formed, namespaces declared, no attribute twice, no undefined entity); its ids are
 * unique; and every reference the writer makes (`url(#…)`, `href="#…"`, `aria-labelledby`) names one of them. Then
 * the same for flowcharts whose strings are random. What it says of a scene written by hand, and of words read back, is
 * in `packages/render/test/SvgXml.test.ts`. A repo test, not a law: it checks the writer.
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
    if (Result.isFailure(read)) return [`${name}: not read`]
    const { scene } = yield* Diagram.drawUnknown(read.success.diagram, read.success.model, options)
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

/** Holds when nothing is found; fails with what is, so a check shrinks to the smallest input that still has it. */
const none = (found: ReadonlyArray<string>) => found.length === 0 ? Effect.succeed(true) : Effect.fail(found)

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
