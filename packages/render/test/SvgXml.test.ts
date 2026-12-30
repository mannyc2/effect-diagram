/**
 * An SVG is XML whatever a scene says: it decodes with `effect/encoding/Xml`, its ids are each its own, every reference
 * names one of them, and its words read back as they were. For scenes of every kind of mark whose strings are random,
 * and for marks called as the writer calls its own. The whole library's `SvgXml` says the same of finished diagrams.
 */
import * as Svg from "@effect-diagram/render/Svg"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import type { Node } from "./svgText.ts"
import { drawn, every, faults, inside, rect, sceneOf as sketch, tagged, text, words, written } from "./svgText.ts"

/** A grain tile, so the literal text also repeats one (`<feImage href="#…">`) instead of computing noise. */
const TILE = "data:image/png;base64,iVBORw0KGgo="

/** What a scene's three texts get wrong: plain, with literal colours in dark, and standing alone. */
const faultsOf = (scene: Scene.Scene, idPrefix?: string) =>
  Effect.gen(function*() {
    const texts = {
      plain: Svg.write(scene, { idPrefix }),
      literal: Svg.write(scene, { colorMode: "literal", scheme: "dark", idPrefix, noise: () => TILE }),
      alone: yield* Svg.writeSelfContained(scene, { idPrefix })
    }
    return Array.flatMap(Record.toEntries(texts), ([how, svg]) => Array.map(faults(svg), (f) => `${how}: ${f}`))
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

/** What a drawing's text says: its title, its description, each line of its words, and each mark's id. */
const said = (root: Node) => ({
  title: Array.map(tagged(root, "title"), words),
  description: Array.map(tagged(root, "desc"), words),
  lines: Array.map(tagged(root, "tspan"), (n) => spaced(words(n))),
  marks: Array.flatMap(every(root), (n) => Array.fromNullishOr(n.attributes["data-mark"]))
})

/** Whether a random scene's text says back all it was given, as XML can hold it. */
const readsBack = (w: Words) => {
  const ids = [w.id, ...Array.map(["label", "image", "data", "icon", "line", "dot"], (s) => `${w.id}#${s}`)]
  const wanted = {
    title: [readBack(w.title || w.token)],
    description: w.description === "" ? [] : [readBack(w.description)],
    lines: Array.map([w.text, w.label], (line) => spaced(readBack(line))),
    marks: Array.map(ids, readBack)
  }
  const got = said(written(sceneOf(w), { idPrefix: w.prefix }))
  return JSON.stringify(got) === JSON.stringify(wanted) ? [] : [`says ${JSON.stringify(got)}`]
}

describe("a drawing's text", () => {
  it("is read by a reader that finds what is wrong: no XML, an id twice, a reference to nothing", () => {
    const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`
    expect(faults(svg(`<rect id="a"/><rect id="b" aria-labelledby="a"/><g filter="url(#b)"/>`))).toEqual([])
    expect(faults(svg(
      `<rect id="a"/><rect id="a"/><use href="#b"/><g filter="url(#c)"/><style>.x{fill:url(#d)}` +
        `@font-face{src:url("#e")}</style><a href="#f"/><image href="#g"/><g aria-labelledby="a h"/>`
    ))).toEqual([
      "id \"a\" 2 times",
      "<use href> names b, no element",
      "<g filter> names c, no element",
      "<style> names d, no element",
      "<g aria-labelledby> names h, no element"
    ])
    for (const bad of [`<rect x="1" x="2"/>`, `<text>&nbsp;</text>`, `<use xlink:href="#a"/>`, `<g>`]) {
      expect(faults(svg(bad)), bad).toHaveLength(1)
    }
  })

  it.effect("is XML that says back its title, lines and ids, for a scene whose every string is random", () =>
    Effect.gen(function*() {
      const result = yield* Arbitrary.checkEffect(
        Arbitrary.schema(Words),
        (w) => Effect.flatMap(faultsOf(sceneOf(w), w.prefix), (wrong) => none(wrong.length > 0 ? wrong : readsBack(w))),
        { runs: 200, seed: 1, size: 8 }
      )
      expect(Arbitrary.formatCheckFailure(result)).toBeUndefined()
    }).pipe(Effect.provide(Text.layerFontsBuiltin)))

  const strings: ReadonlyArray<readonly [string, string, string]> = [
    ["markup", `<b title="x">&amp;</b>`, `<b title="x">&amp;</b>`],
    ["white space of every kind", "a\tb\nc\rd  e", "a\tb\nc\rd  e"],
    ["what XML cannot hold", "a\u0000\u0008b\u000b\u000c\u000e\u001fc\uFFFE\uFFFFd", "abcd"],
    ["half a pair of surrogates, either half", "a\uD83Db\uDE00c\uD83D\uDE00d", "abc\uD83D\uDE00d"],
    ["its own placeholder for the drawing's prefix", "a\u0001b", "ab"],
    ["DEL and the controls after it", "a\u007f\u0085b", "a\u007f\u0085b"]
  ]
  for (const [what, given, back] of strings) {
    it(`reads ${what} back, in words and in an attribute`, () => {
      const root = written(sketch([text({ id: `${given}`, lines: [given], widths: [9] })], { title: given }))
      const own = drawn(root, back)
      const read = [words(tagged(root, "title")[0] ?? root), ...Array.map(inside(own), (n) => spaced(words(n)))]
      expect(read).toEqual([back, spaced(back)])
    })
  }

  it.effect("keeps the writer's own ids apart from a mark's, whatever the mark is called", () =>
    Effect.gen(function*() {
      const scene = (ids: ReadonlyArray<string>) =>
        sketch([
          rect({ id: "grainy", paint: { fill: "sky", effect: "grain" } }),
          ...Array.map(ids, (id) => rect({ id }))
        ], {
          description: "d",
          defs: {
            fills: { sky: { _tag: "LinearGradient", angle: 90, stops: [{ offset: 0, color: "ink" }] } },
            effects: { grain: { _tag: "Grain", amount: 0.3, size: 2, seed: 7 } }
          }
        })
      // The ids the writer makes for its title, its gradient and its grain, and marks called by each of them.
      const made = Array.flatMap(
        every(written(scene([]), { idPrefix: "", noise: () => TILE })),
        (n) => Array.fromNullishOr(n.attributes["id"])
      )
      const names = Array.map(Array.filter(made, (id) => id !== "grainy"), (id) => String.replace(id, /^:/, ""))
      // The title, the description, the gradient, the filter and the tile it repeats.
      expect(names).toHaveLength(5)
      expect(yield* faultsOf(scene(names), "")).toEqual([])
      expect(yield* faultsOf(scene(names), "p-")).toEqual([])
    }).pipe(Effect.provide(Text.layerFontsBuiltin)))
})
