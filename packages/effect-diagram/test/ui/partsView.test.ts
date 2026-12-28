/**
 * A drawing whose parts a reader presses: `partsOf` gathers a scene into plain JSON, and `PartsView` draws it.
 *
 * By hand, a scene 200 by 100: a wall of no part, a line from (60, 50) to (140, 50), the boxes a (10 to 60 across) and
 * b (140 to 190) painted over its ends, their words, the line's word "then" over its middle, and a dot 6 across at
 * (100, 85). Nothing lies between a part's shapes, so each part is one piece, where its first is painted. A finger is
 * 24 px: beside the line and the dot, a clear piece under each takes a press that far across, and one over the line's
 * keeps the 8 px about it for the line. They go under all that is painted since a part as large as a finger, a or b: the
 * line's under the wall too, which takes no press. Where "then" lies on b, over which it is painted, it stays a piece of
 * its own after b.
 */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import { DiagramView, partsOf, PartsView } from "effect-diagram/ui"
import type { Parts, PartsOptions } from "effect-diagram/ui"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import type { View } from "effect/ui"
import { Html, HtmlServer } from "effect/ui/html"
import { Locator, TestHost } from "effect/ui/testing"
import { rasterizer } from "../host.ts"

const A = "nodes/a"
const B = "nodes/b"
const LINE = "edges/a->b"
const DOT = "nodes/dot"

const boxed = (part: string, x: number, more?: Partial<Scene.Rect>): Scene.Rect => ({
  _tag: "Rect",
  id: part,
  part,
  role: "node",
  x,
  y: 30,
  width: 50,
  height: 40,
  ...more
})
const words = (part: string, x: number, line: string): Scene.Mark => ({
  _tag: "Text",
  id: `${part}#label`,
  part,
  role: "label",
  x,
  y: 54,
  anchor: "middle",
  lines: [line],
  widths: [30],
  font: { family: "Geist", size: 12 }
})
/** The scene above, the line's word over its middle unless told where. */
const sceneOf = (then = 100, a?: Partial<Scene.Rect>): Scene.Scene => ({
  ...Scene.empty(200, 100),
  title: "Two steps",
  marks: [
    { _tag: "Rect", id: "wall", role: "decoration", x: 0, y: 0, width: 200, height: 100, paint: { fill: "#fff" } },
    {
      _tag: "Path",
      id: LINE,
      part: LINE,
      role: "edge",
      outline: Scene.polyline([{ x: 60, y: 50 }, { x: 140, y: 50 }]),
      paint: { stroke: "#333" }
    },
    boxed(A, 10, a),
    boxed(B, 140),
    words(A, 35, "Draft"),
    words(B, 165, "Check"),
    words(LINE, then, "then"),
    { _tag: "Ellipse", id: DOT, part: DOT, role: "node", cx: 100, cy: 85, rx: 3, ry: 3, label: "Note" }
  ]
})

/** Each piece as its part and its shapes' tags; one that only takes a press beside its part as such, its shapes left. */
const outlineOf = (parts: Parts) =>
  Array.map(
    parts.pieces,
    ({ clear, part = "none", shapes }) =>
      clear === true ? [`beside ${part}`] : [
        part,
        ...Array.map(shapes, ({ tag }) => tag)
      ]
  )

const json = Schema.fromJsonString(Schema.Unknown)
const encodeJson = Schema.encodeEffect(json)
const decodeJson = Schema.decodeEffect(json)

describe("partsOf", () => {
  it("gathers each part's shapes in one piece, with clear ones for a press beside a thin line and a small dot", () => {
    const parts = partsOf(sceneOf())
    expect(outlineOf(parts)).toEqual([
      [`beside ${LINE}`],
      [`beside ${LINE}`],
      ["none", "rect"],
      [LINE, "path", "text"],
      [A, "rect", "text"],
      [B, "rect", "text"],
      [`beside ${DOT}`],
      [DOT, "ellipse"]
    ])
    // On the screen, however the page scales the drawing: 24 px about the line's word and the line, 8 of them its own.
    const taking = { "vector-effect": "non-scaling-stroke", "pointer-events": "stroke" }
    const [beside, own, , line, , , round] = parts.pieces
    expect(Array.map(beside?.shapes ?? [], ({ attrs }) => attrs)).toMatchObject([
      { ...taking, "stroke-width": "24" },
      { ...taking, d: line?.shapes[0]?.attrs["d"], "stroke-width": "24" }
    ])
    expect(Array.map(own?.shapes ?? [], ({ attrs }) => attrs)).toMatchObject([{ ...taking, "stroke-width": "8" }])
    // The line itself takes a press on its ink, or a bend of it would take one nowhere near it.
    expect(line?.shapes[0]?.attrs["pointer-events"]).toBe("stroke")
    // Through the dot's middle, from its left edge at 97 to its right at 103, and 12 px past each.
    expect(round?.shapes[0]?.attrs).toMatchObject({ ...taking, d: "M97 85h6", "stroke-linecap": "square" })
    expect(parts.attrs).toMatchObject({ role: "group", "aria-label": "Two steps", viewBox: "0 0 200 100" })
  })

  it("puts what takes a press beside lines drawn in a row under all of them, so a press on one is that one's", () => {
    const across = (part: string, y: number, strokeWidth: number): Scene.Mark => ({
      _tag: "Path",
      id: part,
      part,
      role: "edge",
      label: part,
      outline: Scene.polyline([{ x: 0, y }, { x: 200, y }]),
      paint: { stroke: "#333", strokeWidth }
    })
    // The third takes no press, so ends no row. Under the fourth nothing is clear: 40 px wide, it takes one on all of
    // itself, and what is clear beside the fifth goes over it.
    const marks = [
      across("lines/1", 20, 1),
      across("lines/none", 24, 1),
      across("lines/2", 28, 1),
      across("lines/wide", 80, 40),
      across("lines/3", 80, 1)
    ]
    const named = (part: string) => part === "lines/none" ? undefined : part
    expect(outlineOf(partsOf({ ...Scene.empty(200, 100), marks }, { press: named }))).toEqual([
      ["beside lines/1"],
      ["beside lines/2"],
      ["beside lines/1"],
      ["beside lines/2"],
      ["lines/1", "path"],
      ["lines/none", "path"],
      ["lines/2", "path"],
      ["lines/wide", "path"],
      ["beside lines/3"],
      ["beside lines/3"],
      ["lines/3", "path"]
    ])
  })

  it("takes a press beside each small shape of a part, and none between them", () => {
    // A row of a chart: a dot at the top and a word at the foot, far apart; and a word on a box as large as a finger.
    const at = (cy: number): Scene.Mark => ({
      _tag: "Ellipse",
      id: `dot${cy}`,
      part: "rows/a",
      role: "node",
      cx: 100,
      cy,
      rx: 3,
      ry: 3,
      label: "a"
    })
    const parts = partsOf({ ...Scene.empty(200, 100), marks: [at(10), at(90), boxed(B, 140), words(B, 165, "b")] })
    const clear = Array.flatMap(
      parts.pieces,
      (p) => p.clear === true ? [[p.part, ...Array.map(p.shapes, (s) => s.attrs["d"])]] : []
    )
    expect(clear).toEqual([["rows/a", "M97 10h6", "M97 90h6"]])
  })

  it("keeps a shape painted over another part's over it, in a piece of its own", () => {
    expect(outlineOf(partsOf(sceneOf(150)))).toEqual([
      [`beside ${LINE}`],
      [`beside ${LINE}`],
      ["none", "rect"],
      [LINE, "path"],
      [A, "rect", "text"],
      [B, "rect", "text"],
      [LINE, "text"],
      [`beside ${DOT}`],
      [DOT, "ellipse"]
    ])
  })

  it("presses no part drawn with others through one fade, which are one picture", () => {
    const scene = sceneOf()
    const grouped = Array.map(scene.marks, (m): Scene.Mark => m.part === A || m.part === B ? { ...m, group: "g" } : m)
    const parts = partsOf({ ...scene, marks: grouped, groups: [{ id: "g", opacity: 0.5 }] })
    expect(outlineOf(parts)[4]).toEqual(["none", "g"])
    expect(Record.keys(parts.pressed)).toEqual([LINE, DOT])
    // A group that only moves them is written round each.
    const moved = partsOf({ ...scene, marks: grouped, groups: [{ id: "g", transform: [1, 0, 0, 1, 0, 5] }] })
    expect(outlineOf(moved)[4]).toEqual([A, "g", "g"])
    expect(Record.keys(moved.pressed)).toEqual([A, B, LINE, DOT])
  })

  it("names what a reader may press: the parts with words of their own, or those `press` names", () => {
    const named = (parts: Parts) => Array.map(Record.toEntries(parts.pressed), ([part, { name }]) => [part, name])
    expect(named(partsOf(sceneOf()))).toEqual([[A, "Draft"], [B, "Check"], [LINE, "then"], [DOT, "Note"]])
    const press = (part: string, label: string | undefined) =>
      part === A ? `Step: ${label}` : part === B ? " " : undefined
    expect(named(partsOf(sceneOf(), { press }))).toEqual([[A, "Step: Draft"]])
  })

  it("tells `press` a part's own words, though they be its key, and none where it has none or blank ones", () => {
    const scene = sceneOf()
    const line = (part: string, label?: string): Scene.Mark => ({
      _tag: "Path",
      id: part,
      part,
      role: "edge",
      outline: Scene.polyline([{ x: 10, y: 10 }, { x: 40, y: 10 }]),
      paint: { stroke: "#333" },
      label
    })
    const marks = [...scene.marks, line("edges/bare"), line("edges/blank", " "), words("apple", 165, "apple")]
    const named = (options?: PartsOptions) =>
      Record.map(partsOf({ ...scene, marks }, options).pressed, ({ name }) => name)
    const own = { [A]: "Draft", [B]: "Check", [LINE]: "then", [DOT]: "Note", apple: "apple" }
    expect(named()).toEqual(own)
    expect(named({ press: (_, label) => label ?? "Pays for" }))
      .toEqual({ ...own, "edges/bare": "Pays for", "edges/blank": "Pays for" })
  })

  it("ties a part to what its model does and what is drawn round it, and to nothing the drawing leaves out", () => {
    const scene = sceneOf()
    const group = boxed("groups/g", 5, { y: 20, width: 60, height: 60, role: "group" })
    const parts = partsOf({ ...scene, marks: [group, ...scene.marks] }, {
      tied: (part) => part === A ? [A, LINE, B, "nodes/elsewhere"] : []
    })
    expect(Array.map([A, B], (part) => parts.pressed[part]?.tied)).toEqual([[LINE, B, "groups/g"], []])
  })

  it("lets a link go for the press on a part that is pressed, and keeps it on one that isn't", () => {
    const linked = sceneOf(100, { link: "https://example.com/draft" })
    const gone = partsOf(linked)
    expect(outlineOf(gone)[4]).toEqual([A, "rect", "text"])
    expect(Array.map([A, B], (part) => gone.pressed[part]?.link)).toEqual(["https://example.com/draft", undefined])
    const shown = partsOf(linked, { press: () => undefined })
    expect(outlineOf(shown)[2]).toEqual([A, "a", "text"])
    expect(shown.pieces[2]?.shapes[0]?.attrs).toMatchObject({
      href: "https://example.com/draft",
      "pointer-events": "auto"
    })
  })

  it.effect("is plain JSON, and takes its options before its scene too", () =>
    Effect.gen(function*() {
      const parts = partsOf(sceneOf(), { scheme: "attribute", label: "Steps" })
      expect(yield* Effect.flatMap(encodeJson(parts), decodeJson)).toStrictEqual(parts)
      expect(partsOf({ scheme: "attribute", label: "Steps" })(sceneOf())).toEqual(parts)
    }))
})

/** A page that pins what is pressed and lets go when none is, and keeps what it was told and any key it hears. */
const pageOf = (parts: Parts) =>
  Html.component({
    name: "Page",
    model: Schema.Struct({ pinned: Schema.UndefinedOr(Schema.String), said: Schema.Array(Schema.String) }),
    message: Schema.Struct({ pressed: Schema.optional(Schema.UndefinedOr(Schema.String)), said: Schema.String })
  }).make({
    init: () => ({ pinned: undefined, said: [] }),
    update: ($, message) => ({
      pinned: "pressed" in message ? message.pressed : $.model.pinned,
      said: [...$.model.said, message.said]
    }),
    view: (h, { pinned }) =>
      h.main.on("click", () => ({ said: "beside" })).children(PartsView(h, parts, {
        pinned,
        onPress: (part) => ({ pressed: part, said: `press ${part}` }),
        onPoint: (part) => ({ said: `point ${part}` })
      }))
  })

const isElement = /*#__PURE__*/ Data.taggedEnum<TestHost.TestNode>().$is("Element")

const opened = (parts: Parts) =>
  Effect.gen(function*() {
    const page = yield* TestHost.mount(pageOf(parts), {})
    yield* TestHost.settle
    const groups = () => Array.filter(page.all(Locator.tag("g")), isElement)
    const isClear = ({ attrs }: TestHost.TestElement) =>
      attrs["data-part"] === undefined && attrs["aria-hidden"] === "true"
    const drawn = () => Array.filter(groups(), (g) => !isClear(g))
    const fire = (at: TestHost.TestElement | undefined, event: string, payload: unknown = {}) => {
      if (at !== undefined) Locator.fire(at, event, payload)
      return TestHost.settle
    }
    const drawing = (event: string, payload?: unknown) =>
      Effect.suspend(() => fire(Array.filter(page.all(Locator.tag("svg")), isElement)[0], event, payload))
    return {
      /** Sends an event to a part's piece, its first unless told which. */
      send: (part: string, event: string, payload?: unknown, nth = 0) =>
        fire(Array.filter(drawn(), (g) => g.attrs["data-part"] === part)[nth], event, payload),
      /** A press on the nth of the clear pieces. */
      pressClear: (nth: number) => fire(Array.filter(groups(), isClear)[nth], "click"),
      /** A press in the drawing, on none of its parts. */
      beside: drawing("click"),
      /** A key heard with the drawing focused. */
      key: (key: string) => drawing("keydown", { key }),
      /** Each piece's part, its state, and what it is to a screen reader. */
      seen: () =>
        Array.map(drawn(), ({ attrs }) => [
          attrs["data-part"] ?? "none",
          attrs["data-state"] ?? "",
          attrs["role"] ?? (attrs["aria-hidden"] === "true" ? "hidden" : ""),
          attrs["aria-label"] ?? "",
          attrs["aria-pressed"] ?? ""
        ]),
      said: () => page.model()?.said
    }
  })

const run = <A, E>(f: Effect.Effect<A, E, TestHost.TestHost | Scope.Scope>) =>
  f.pipe(Effect.scoped, Effect.provide(TestHost.layer()))

describe("PartsView", () => {
  // Pressing the line's word pins the line; it ties a and b, so the dot alone is faint, and the wall never is.
  const parts = partsOf(sceneOf(150), { tied: (part) => part === LINE ? [A, B] : [] })

  it.effect("makes one button of each part, pins the one pressed and draws faint what it isn't tied to", () =>
    run(Effect.gen(function*() {
      const t = yield* opened(parts)
      expect(t.seen()).toEqual([
        ["none", "", "", "", ""],
        [LINE, "", "button", "then", "false"],
        [A, "", "button", "Draft", "false"],
        [B, "", "button", "Check", "false"],
        [LINE, "", "hidden", "", ""],
        [DOT, "", "button", "Note", "false"]
      ])
      // On the line's word, its second piece.
      yield* t.send(LINE, "click", {}, 1)
      expect(t.seen()).toEqual([
        ["none", "", "", "", ""],
        [LINE, "pinned", "button", "then", "true"],
        [A, "", "button", "Draft", "false"],
        [B, "", "button", "Check", "false"],
        [LINE, "pinned", "hidden", "", ""],
        [DOT, "faded", "button", "Note", "false"]
      ])
    })))

  it.effect("takes a press beside a small part, and lets go on one beside them all, which is the page's with no pin", () =>
    run(Effect.gen(function*() {
      const t = yield* opened(parts)
      yield* t.beside
      yield* t.pressClear(2)
      yield* t.beside
      yield* t.beside
      expect(t.said()).toEqual(["beside", `press ${DOT}`, "press undefined", "beside"])
    })))

  it.effect("is pressed by Enter and Space, lets go by Escape, and takes no other key", () =>
    run(Effect.gen(function*() {
      const t = yield* opened(parts)
      for (const key of ["Escape", "Tab", "Enter", "a", "Escape", " "]) yield* t.send(A, "keydown", { key })
      expect(t.said()).toEqual([`press ${A}`, "press undefined", `press ${A}`])
      // After a press beside a part's shapes, which focuses the drawing, not the part.
      for (const key of ["a", "Escape"]) yield* t.key(key)
      expect(t.said()).toEqual([`press ${A}`, "press undefined", `press ${A}`, "press undefined"])
    })))

  it.effect("tells the page what a mouse is over, and nothing of a finger", () =>
    run(Effect.gen(function*() {
      const t = yield* opened(parts)
      for (const pointerType of ["mouse", "touch"]) {
        yield* t.send(B, "pointerenter", { pointerType })
        yield* t.send(B, "pointerleave", { pointerType })
      }
      expect(t.said()).toEqual([`point ${B}`, "point undefined"])
    })))

  it.effect("pins nothing where the part pinned is none this drawing can press", () =>
    run(Effect.gen(function*() {
      const other = yield* opened(partsOf(sceneOf(), { press: (part, label) => part === A ? label : undefined }))
      yield* other.send(A, "click")
      expect(Array.map(other.seen(), ([, state]) => state)).toEqual(["", "faded", "pinned", "faded", "faded"])
      const elsewhere = yield* opened({ ...parts, pressed: {} })
      expect(Array.map(elsewhere.seen(), ([, , role]) => role)).toEqual(["", "", "", "", "", ""])
    })))
})

const server = (view: (h: Html.H<null>) => View.Content<null>) =>
  Effect.map(
    HtmlServer.renderToHtml(
      Html.component({ name: "Page", model: Schema.Null, message: Schema.Null }).make({
        init: () => null,
        update: ($) => $.model,
        view
      }),
      {},
      { budget: 0 }
    ),
    ({ html }) =>
      String.replace(
        Option.getOrThrow(String.match(html, /<svg[^]*<\/svg>/))[0],
        /var\(--[\w-]+,([^()]+)\)/g,
        "$1"
      )
  )

layer(Layer.merge(rasterizer, Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin))))(
  "a drawing's parts",
  (it) => {
    it.effect("draw every type's example as `DiagramView` does, to the pixel", () =>
      Effect.gen(function*() {
        const { rasterize } = yield* Png.Rasterizer
        const drawnAs = (view: (h: Html.H<null>) => View.Content<null>) =>
          Effect.flatMap(server(view), (svg) => rasterize(svg, { scale: 1 }))
        const differ: Array<string> = []
        for (const { diagram } of Types.all) {
          const { scene } = yield* Diagram.draw(diagram, diagram.guide.example, { width: 640 })
          const parts = partsOf(scene)
          const [plain, gathered] = yield* Effect.all([
            drawnAs((h) => DiagramView(h, scene)),
            drawnAs((h) => PartsView(h, parts, { onPress: () => null }))
          ], { concurrency: 1 })
          if (!Array.makeEquivalence<number>((a, b) => a === b)([...plain], [...gathered])) differ.push(diagram.name)
        }
        expect(differ).toEqual([])
      }), 60_000)
  }
)
