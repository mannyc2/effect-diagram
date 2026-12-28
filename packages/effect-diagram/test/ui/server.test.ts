// @vitest-environment happy-dom
/**
 * The views on the server and in hydration: the drawing ships with no script, hydration adopts every node with a
 * state under 400 B, a board given no width ships every form, and the page's cards and the description are HTML.
 * Each test names today's test it follows.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as FlowModel } from "effect-diagram/types/flowchart"
import { DiagramView, Figure, Responsive } from "effect-diagram/ui"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { View } from "effect/ui"
import { Html, HtmlServer, Markdown, MarkdownParser } from "effect/ui/html"
import { ssr, TestAnimationFrames } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { branching } from "../drag-models.ts"

/** Whether a test host's node is an element. */
const isElement = /*#__PURE__*/ Data.taggedEnum<TestHost.TestNode>().$is("Element")

const flow = Flowchart.guide.example as FlowModel
type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const page = (view: (h: Html.H<never>) => View.Content<never>) =>
  Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view
  })
const server = (view: (h: Html.H<never>) => View.Content<never>) =>
  Effect.map(HtmlServer.renderToHtml(page(view), {}, { budget: 0 }), (r) => r.html)
const parse = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, "text/html")
const drawn = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, width?: number) =>
  Effect.map(Diagram.draw(diagram, model, { width }), (d) => d.scene)
/** A flowchart's forms from 320 to 1440 px, drawn by the host under its own measure: what a `Figure` is handed. */
const formsOf = (model: FlowModel) =>
  Effect.map(
    Diagram.responsive(Flowchart, model, { min: 320, max: 1440 }),
    Array.map((f) => ({ from: f.from, scene: f.drawn.scene }))
  )

describe("BoardView on the server and in hydration", () => {
  // Feature 64 (today's Presenters:257, s1 board-ssr.test.ts:34).
  it.effect("ships the drawing with no script and hydrates by adopting every node, a state under 400 B", () =>
    run(Effect.gen(function*() {
      const board = yield* Board.make(Flowchart, branching(12), { width: 640 })
      const result = yield* ssr(page(BoardView.make(board)), {})
      expect(result.adopted).toContain("/Page/BoardView[]")
      expect(result.html).toContain(`data-mark="nodes/n3"`)
      expect(result.html).not.toContain("<script")
      expect(HtmlServer.serializeState(result.state).length).toBeLessThan(400)
    })))

  it.effect("given no width, ships every form under container queries, and the first measure re-forms at once", () =>
    run(Effect.gen(function*() {
      const board = yield* Board.make(Flowchart, branching(12))
      const result = yield* ssr(page(BoardView.make(board)), {})
      const doc = parse(result.html)
      const forms = doc.querySelectorAll(".ed-board > div[class^=ed-r]")
      expect(forms.length).toBeGreaterThan(1)
      expect(doc.querySelector(".ed-board > style")?.textContent).toContain("@container")
      expect(result.adopted).toContain("/Page/BoardView[]")
      expect(HtmlServer.serializeState(result.state).length).toBeLessThan(400)
      // The live board measures its box: the form for it, drawn at once, with no transition after.
      const t = yield* TestBoard.make(Flowchart)(branching(12))
      yield* t.resize(400)
      expect(t.cost().frames).toBe(1)
      yield* t.frame(100)
      expect(t.cost().frames).toBe(0)
      expect((yield* SubscriptionRef.get(t.board.state)).width).toBe(400)
    })))

  // s1 board-ssr.test.ts:45: the text floor holds and the box scrolls.
  it.effect("keeps the text floor for a scene that cannot fit its room, and its box scrolls", () =>
    run(Effect.gen(function*() {
      const board = yield* Board.make(Flowchart, branching(12), { width: 120 })
      const s = yield* SubscriptionRef.get(board.state)
      expect(s.scene.fit.given).toBe(120)
      const html = yield* server(BoardView.make(board))
      const svg = parse(html).querySelector("svg")
      expect(svg?.getAttribute("style")).toMatch(/min-width:\d+(\.\d+)?px/)
      expect(parse(html).querySelector(".ed-board")?.getAttribute("style")).toContain("overflow-x:auto")
    })))

  // Feature 52 (today's BoardElements:60): the description as HTML, headings from h3, a list from its number.
  it.effect("writes the description as HTML beside the drawing: headings from h3, lists and a table", () =>
    run(Effect.gen(function*() {
      const description =
        "# Steps\n\n- write\n- check\n\n| Step | Who |\n| --- | --- |\n| write | me |\n\n3. three\n4. four"
      const board = yield* Board.make(Flowchart, { ...flow, description }, { width: 640 })
      const said = parse(yield* server(BoardView.make(board))).querySelector(".ed-said")
      expect(said?.querySelector("h3")?.textContent).toBe("Steps")
      expect(said?.querySelectorAll("ul li").length).toBe(2)
      expect(said?.querySelector("table td")?.textContent).toBe("write")
      expect(said?.querySelector("ol")?.getAttribute("start")).toBe("3")
    })))

  // Feature 52 with no parser: paragraphs, headings, lists and tables as Markdown renders them, the words as they are.
  it.effect("writes a description's paragraphs, headings, lists and tables as Markdown does, with no parser", () =>
    run(Effect.gen(function*() {
      const scene = yield* drawn(Flowchart, flow, 640)
      const said = (description: string) =>
        Effect.map(
          server((h) => Responsive(h, [{ from: 0, scene: { ...scene, description } }])),
          (html) => parse(html).querySelector(".ed-said")?.innerHTML
        )
      const texts = [
        scene.description,
        "Budget: 3 leaves, $1,300,000 in all; 10:30, 50% (a.b) \"c\" it's x=y?",
        "Line one\n  line two \nline three",
        "\n\nPara one.\n\n\n   Para two, with  two spaces.\n\n",
        "   ",
        "# Steps\n\n- write\n- check\n\n| Step | Who |\n| --- | :-: |\n| write | me |\n\n3. three\n4. four",
        "## Two ##\ntext right after\n- a\n- b\ntext after list\n\n#not a heading\n#",
        "| a | b |\n|:--|--:|\n| 1 | 2 | 9 |\n| 3 |\n\n| x |\n| - |\n| y \\| z |\n- after",
        "Para\n# Heading\n1. one\n2) two\n\ntext\n2. not a list\n\n* a\n+ b\n- c\n\n- a\n\n- b",
        // Lists nested by indent, as a tree type describes its levels; lazy and blank-separated lines of an item.
        "A tree: 4 leaves.\n- a: 1\n  - a1: 2\n  - a2: 3\n- b: 4\n  - b1\n    - b11\n      deeper text\n- c",
        "1. one\n   - x\n   - y\n2. two\n\n   more of two\n3. three\n\nafter",
        "- a\nlazy line\n- b\n  * b1\n  * b2\n- c\n\n  more of c\n\nnot c",
        "- a\n  | x | y |\n  | - | - |\n  | 1 | 2 |\n- b\n   - three spaces in\n- c"
      ]
      for (const text of texts) {
        const markdown = parse(
          yield* server((h) =>
            Markdown.view(h, MarkdownParser.parseMarkdownLenient(text).document, {
              views: { Heading: (h, { level }, content) => h.el(`h${Math.min(6, level + 2)}`).children(content) }
            })
          )
        )
        expect(yield* said(text), Formatter.format(text)).toBe(markdown.body.firstElementChild?.innerHTML)
      }
      // Marks inside a line are words: a label's asterisk or underscore is not emphasis, nor its address a link.
      expect(yield* said("*a* and `b` and a_b_c & [c](d)")).toBe("<p>*a* and `b` and a_b_c &amp; [c](d)</p>")
      expect(yield* said("ask www.example.com A? then https://a.b/c.")).toBe(
        "<p>ask www.example.com A? then https://a.b/c.</p>"
      )
    })))

  // Features 61 and 68 (today's BoardElements:122 and :172).
  it.effect("draws the page's cards over their parts, letting the pointer through, and a copy of each out of sight", () =>
    run(Effect.gen(function*() {
      const board = yield* Board.make(Flowchart, flow, { width: 640 })
      const s = yield* SubscriptionRef.get(board.state)
      const html = yield* server(
        BoardView.make(board, {
          plugins: [
            BoardView.plugins.cards((part, h) =>
              String.startsWith(part, "nodes/") ? Option.some(h.span.children(`card ${part}`)) : Option.none()
            )
          ]
        })
      )
      const doc = parse(html)
      expect(doc.querySelector(".ed-cards")?.getAttribute("style")).toContain("pointer-events:none")
      const card = doc.querySelector(`[data-card="nodes/draw"]`)
      const b = Scene.bounds(Scene.ofPart(s.scene, "nodes/draw"))
      const pct = (n: number, of: number) => `${Math.round((n / of) * 10000) / 100}%`
      expect(card?.getAttribute("style")).toContain(`left:${pct(b.x, s.scene.width)}`)
      expect(card?.textContent).toBe("card nodes/draw")
      expect(doc.querySelectorAll("[data-card]").length).toBe(3)
      const copies = doc.querySelector(".ed-measure")
      expect([copies?.getAttribute("aria-hidden"), copies?.hasAttribute("inert")]).toEqual(["true", true])
      expect(copies?.querySelector(`[data-measure="nodes/draw"]`)?.getAttribute("style")).toContain(
        `width:${b.width}px`
      )
    })))
})

describe("DiagramView, Responsive and Figure", () => {
  // Feature 64 (today's Presenters:200): every mark where `Svg.write` puts it.
  it.effect("puts every mark where Svg.write puts it", () =>
    run(Effect.gen(function*() {
      const scene = yield* drawn(Flowchart, branching(8), 640)
      const view = parse(yield* server((h) => DiagramView(h, scene)))
      const svg = new DOMParser().parseFromString(Svg.write(scene), "image/svg+xml")
      const geometry = (doc: Document) =>
        Array.map([...doc.querySelectorAll("[data-mark]")], (e) => {
          const at = (name: string) => e.getAttribute(name) ?? ""
          const spans = Array.map([...e.querySelectorAll("tspan")], (t) =>
            `${t.getAttribute("x")},${t.getAttribute("y")}`)
          return Array.join([
            at("data-mark"),
            String.toLowerCase(e.tagName),
            at("x"),
            at("y"),
            at("width"),
            at("height"),
            at("d"),
            ...spans
          ], " ")
        })
      expect(geometry(view)).toEqual(geometry(svg))
    })))

  // Feature 20 (today's BoardElements:161): a linked mark keeps its link; a script's is dropped.
  it.effect("draws a scene with its title, description, links and presenter states", () =>
    run(Effect.gen(function*() {
      const scene = yield* drawn(Flowchart, flow, 640)
      const linked: Scene.Scene = {
        ...scene,
        marks: Array.map(scene.marks, (m) =>
          m.id === "nodes/write"
            ? { ...m, link: "https://example.com/write" }
            : m.id === "nodes/draw"
            ? { ...m, link: "javascript:alert(1)" }
            : m)
      }
      const state = new Map([["nodes/check", "active"]])
      const doc = parse(yield* server((h) => DiagramView(h, linked, { label: "Flow", scheme: "auto", state })))
      expect(doc.querySelector("svg")?.getAttribute("aria-label")).toBe("Flow")
      expect(doc.querySelector("svg title")?.textContent).toBe("Flow")
      expect(doc.querySelector(`a[href="https://example.com/write"] [data-mark="nodes/write"]`)).not.toBeNull()
      expect(String.toLowerCase(doc.querySelector(`[data-mark="nodes/draw"]`)?.parentElement?.tagName ?? "")).toBe(
        "svg"
      )
      expect(doc.querySelector(`[data-mark="nodes/check"]`)?.getAttribute("data-state")).toBe("active")
      expect(doc.querySelector(`[data-mark="nodes/write"]`)?.getAttribute("style")).toContain("light-dark(")
      expect(doc.querySelector("svg")?.getAttribute("style")).toContain("color-scheme:light dark")
    })))

  it.effect("calls a scene made by hand by its title, or a drawing where it has none", () =>
    run(Effect.gen(function*() {
      const named = (title = "") =>
        Effect.map(
          server((h) => DiagramView(h, { ...Scene.empty(10, 10), title })),
          (html) => parse(html).querySelector("svg")?.getAttribute("aria-label")
        )
      expect([yield* named(), yield* named("The lab")]).toEqual(["drawing", "The lab"])
    })))

  it.effect("ships every form of a drawing under container queries, with no script", () =>
    run(Effect.gen(function*() {
      const forms = yield* Diagram.responsive(Flowchart, branching(12), { min: 320, max: 1440 })
      const drawings = Array.map(forms, (f) => ({ from: f.from, scene: f.drawn.scene }))
      const result = yield* ssr(page((h) => Responsive(h, drawings)), {})
      const doc = parse(result.html)
      expect(doc.querySelectorAll(".ed-responsive svg").length).toBe(drawings.length)
      expect(doc.querySelector(".ed-responsive style")?.textContent).toContain("@container")
      expect(result.html).not.toContain("<script")
    })))

  it.effect("scopes a drawing's form classes to it, so two responsive drawings on a page keep their own forms", () =>
    run(Effect.gen(function*() {
      // The classes were `ed-r<i>-<from>` on every drawing, so one drawing's container rules showed another's forms.
      const a = yield* drawn(Flowchart, branching(4), 320)
      const b = yield* drawn(Flowchart, branching(4), 640)
      const one = [{ from: 0, scene: a }, { from: 480, scene: b }]
      const two = [{ from: 0, scene: a }, {
        from: 600,
        scene: b
      }]
      const doc = parse(yield* server((h) => h.div.children(Responsive(h, one), Responsive(h, two))))
      const drawings = [...doc.querySelectorAll(".ed-responsive")]
      expect(drawings).toHaveLength(2)
      for (const d of drawings) {
        const names = Array.map(
          [...String.matchAll(d.querySelector("style")?.textContent ?? "", /\.(ed-r[\w-]+)/g)],
          (m) => m[1]
        )
        expect(names.length).toBeGreaterThan(0)
        for (const name of names) for (const e of doc.querySelectorAll(`.${name}`)) expect(d.contains(e)).toBe(true)
      }
    })))

  it.effect("re-forms a figure when its box resizes, moving between the forms", () =>
    run(Effect.gen(function*() {
      const host = yield* TestHost.TestHost
      const forms = yield* formsOf(branching(12))
      const root = yield* TestHost.mount(page((h) => Figure(h, forms)), {})
      yield* TestHost.settle
      expect(root.all(Locator.tag("svg")).length).toBeGreaterThan(1)
      const measure = (width: number) => {
        Option.getOrUndefined(Array.findFirst(host.host.mounts(), (m) => m.mount.name === "MeasureFigure"))?.answer({
          width,
          reduced: false
        })
        return TestHost.settle
      }
      const viewBox = () => {
        const svg = root.all(Locator.tag("svg"))[0]
        return isElement(svg) ? svg.attrs["viewBox"] : undefined
      }
      // The rail under 343 px, the wide form from there.
      yield* measure(330)
      expect(root.all(Locator.tag("svg")).length).toBe(1)
      const narrow = viewBox()
      yield* measure(1200)
      yield* TestAnimationFrames.fire(100)
      yield* TestHost.settle
      const between = viewBox()
      yield* TestAnimationFrames.fire(150)
      yield* TestHost.settle
      const wide = viewBox()
      expect(narrow).toMatch(/^0 0 157 /)
      expect(wide).toMatch(/^0 0 395 /)
      expect(between).not.toBe(narrow)
    })))

  // FINISH M6, Phase 0: `Figure` drew on the read with `Effect.runSync`; it takes the forms its host drew.
  it.effect("shows the forms its host drew, a measure that waits too, and draws none itself", () =>
    run(Effect.gen(function*() {
      // By hand: one form from 0, a scene 120 by 60 that draws nothing, is one svg whose viewBox is the scene's size.
      const one = parse(yield* server((h) => Figure(h, [{ from: 0, scene: Scene.empty(120, 60) }])))
      expect(one.querySelectorAll(".ed-figure svg").length).toBe(1)
      expect(one.querySelector(".ed-figure svg")?.getAttribute("viewBox")).toBe("0 0 120 60")
      // The host's measure waits (a face to load), so its draw suspends: the view is handed the forms, and waits on none.
      const waiting = Text.TextMetrics.of({
        prepare: (fonts) => Effect.andThen(Effect.promise(() => Promise.resolve()), Text.metricsBuiltin.prepare(fonts))
      })
      const forms = yield* formsOf(branching(12)).pipe(Effect.provideService(Text.TextMetrics, waiting))
      // The rail from 320 px and the wide form from 343 px, as the test above measures them.
      expect(Array.map(forms, (f) => [f.from, f.scene.width])).toEqual([[320, 157], [343, 395]])
      const html = yield* server((h) => Figure(h, forms))
      expect(parse(html).querySelectorAll(".ed-figure svg").length).toBe(2)
    })))
})

describe("DiagramView, Responsive and Figure", () => {
  it.effect("aligns DiagramView and BoardView with Svg on font quoting, monospace stack, layers, and safeCssValue (#17)", () =>
    run(Effect.gen(function*() {
      const scene: Scene.Scene = {
        ...Scene.empty(120, 60),
        palette: { bad: { light: "url(//evil.example/x.svg#p)" }, ok: { light: "rgb(10 20 30 / 0.5)" } },
        marks: [
          {
            _tag: "Rect",
            id: "r",
            layer: "bg",
            role: "node",
            x: 0,
            y: 0,
            width: -5,
            height: 20,
            paint: { fill: "url(//evil.example/a.svg#b)", stroke: "ok" }
          },
          {
            _tag: "Text",
            id: "t",
            layer: "fg",
            role: "label",
            x: 10,
            y: 20,
            lines: ["code"],
            widths: [30],
            font: { family: `JetBrains Mono";color:red`, size: 12 },
            anchor: "start"
          }
        ]
      }
      const doc = parse(yield* server((h) => DiagramView(h, scene, { scheme: "attribute" })))
      expect(doc.querySelector(`g[data-layer="bg"] [data-mark="r"]`)).not.toBeNull()
      expect(doc.querySelector(`g[data-layer="fg"] [data-mark="t"]`)).not.toBeNull()
      const rect = doc.querySelector(`[data-mark="r"]`)
      expect(rect?.getAttribute("width")).toBe("0")
      expect(rect?.getAttribute("fill")).toBeNull()
      expect(rect?.getAttribute("style")).toContain("rgb(10 20 30 / 0.5)")
      const svgStyle = doc.querySelector("svg")?.getAttribute("style") ?? ""
      expect(svgStyle).toContain("ui-monospace, monospace")
      expect(svgStyle).not.toContain(`";color:red`)
      const board = yield* Board.make(Flowchart, flow, { width: 640 })
      const attrHtml = yield* server(BoardView.make(board, { scheme: "attribute" }))
      expect(attrHtml).toContain(`[data-theme="dark"] .ed-root`)
    })))

  it.effect("nests groups and the camera as Svg does, the viewport's runs outside the camera", () =>
    run(Effect.gen(function*() {
      const box = (id: string, group?: string): Scene.Mark => ({
        _tag: "Rect",
        id,
        role: "node",
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        ...(group !== undefined && { group })
      })
      const scene: Scene.Scene = {
        ...Scene.empty(120, 60),
        camera: [2, 0, 0, 2, 0, 0],
        groups: [{ id: "card", opacity: 0.5, transform: [1, 0, 0, 1, 5, 0] }, { id: "hud", space: "viewport" }],
        marks: [box("w"), box("photo", "card"), box("title", "hud")]
      }
      const doc = parse(yield* server((h) => DiagramView(h, scene)))
      const camera = doc.querySelector(`g[data-camera]`)
      expect(camera?.getAttribute("transform")).toBe("matrix(2 0 0 2 0 0)")
      expect(camera?.querySelector(`[data-mark="w"]`)).not.toBeNull()
      const card = camera?.querySelector(`g[data-group="card"]`)
      expect([card?.getAttribute("transform"), card?.getAttribute("opacity")]).toEqual(["matrix(1 0 0 1 5 0)", "0.5"])
      expect(card?.querySelector(`[data-mark="photo"]`)).not.toBeNull()
      expect(doc.querySelector(`g[data-group="hud"] [data-mark="title"]`)?.closest("g[data-camera]")).toBeNull()
    })))

  it.effect("draws a picture cut by CSS inset(), never a shared clip id, and a placeholder for an asset", () =>
    run(Effect.gen(function*() {
      const photo = (id: string, href: string): Scene.Mark => ({
        _tag: "Image",
        id,
        role: "node",
        x: 10,
        y: 20,
        width: 100,
        height: 100,
        href,
        radius: 8,
        natural: { width: 400, height: 200 },
        alt: "A cat"
      })
      const scene = Scene.overlay(Scene.empty(200, 160), [
        photo("cat", "https://example.test/cat.png"),
        photo("logo", "asset:logo")
      ])
      const doc = parse(yield* server((h) => DiagramView(h, scene)))
      const cat = doc.querySelector(`image[data-mark="cat"]`)
      expect(Array.map(["x", "width", "href", "preserveAspectRatio", "aria-label"], (k) => cat?.getAttribute(k)))
        .toEqual([
          "-40",
          "200",
          "https://example.test/cat.png",
          "none",
          "A cat"
        ])
      expect(cat?.getAttribute("style")).toContain("clip-path:inset(0px 50px 0px 50px round 8px)")
      expect(doc.querySelector("clipPath")).toBeNull()
      const logo = doc.querySelector(`[data-mark="logo"]`)
      expect([String.toLowerCase(logo?.tagName ?? ""), logo?.getAttribute("stroke-dasharray")]).toEqual(["rect", "4 4"])
    })))

  it.effect("defines each gradient, effect and clip once in its <defs>, named by what it draws in the scheme", () =>
    run(Effect.gen(function*() {
      const box = (id: string, x: number, paint: Scene.Paint, clip?: Scene.ClipShape): Scene.Mark => ({
        _tag: "Rect",
        id,
        role: "node",
        x,
        y: 10,
        width: 40,
        height: 40,
        paint,
        ...(clip !== undefined && { clip })
      })
      const scene = Scene.repaint({
        ...Scene.empty(200, 60),
        type: "test",
        defs: {
          fills: {
            sky: {
              _tag: "LinearGradient",
              angle: 90,
              stops: [{ offset: 0, color: "accent" }, { offset: 1, color: "#ffffff" }]
            }
          }
        },
        marks: [
          box("a", 10, { fill: "sky", effect: "shadow-md" }),
          box("b", 60, { fill: "sky" }, { _tag: "Ellipse", cx: 80, cy: 30, rx: 20, ry: 10 }),
          box("c", 110, { fill: "accent", blend: "multiply" })
        ]
      }, Look.standard)
      const view = (scheme: Look.Scheme) => Effect.map(server((h) => DiagramView(h, scene, { scheme })), parse)
      const light = yield* view("light")
      const dark = yield* view("dark")
      const defined = [...light.querySelectorAll("defs > [id]")]
      expect(Array.map(defined, (e) => [String.toLowerCase(e.tagName), String.slice(e.id, 0, 6)])).toEqual([
        ["filter", "ed-fx-"],
        ["lineargradient", "ed-fx-"],
        ["clippath", "ed-fx-"]
      ])
      // Every url() the drawing names is one its defs hold, and each is held once.
      const named = Array.map([...String.matchAll(light.body.innerHTML, /url\(#([^)]+)\)/g)], (m) => m[1])
      expect(new Set(named)).toEqual(new Set(Array.map(defined, (e) => e.id)))
      const [shadow, sky, cut] = Array.map(defined, (e) => `url(#${e.id})`)
      const mark = (id: string) => light.querySelector(`[data-mark="${id}"]`)
      expect([mark("a")?.getAttribute("fill"), mark("b")?.getAttribute("fill")]).toEqual([sky, sky])
      expect(mark("a")?.closest("g[filter]")?.getAttribute("filter")).toBe(shadow)
      expect(mark("b")?.closest("g[clip-path]")?.getAttribute("clip-path")).toBe(cut)
      expect(mark("c")?.closest("g[style]")?.getAttribute("style")).toBe("mix-blend-mode:multiply")
      // A stop names its token through its variable, the scheme's colour the fallback, so a dark view's is its own.
      const stops = (doc: Document) => Array.map([...doc.querySelectorAll("stop")], (s) => s.getAttribute("style"))
      expect(stops(light)).toEqual(["stop-color:var(--ed-accent,#3764cd)", "stop-color:#ffffff"])
      expect(stops(dark)).toEqual(["stop-color:var(--ed-accent,#94b7fe)", "stop-color:#ffffff"])
      expect(dark.querySelector("defs > [id]:has(stop)")?.id).not.toBe(defined[1]?.id)
    })))

  it.effect("paints a stroke with a gradient, and keeps a map's turn and scale and a fixed line's width", () =>
    run(Effect.gen(function*() {
      const fills: Scene.Defs["fills"] = {
        sky: { _tag: "LinearGradient", angle: 0, stops: [{ offset: 0, color: "#f00" }, { offset: 1, color: "#00f" }] }
      }
      const scene = Scene.repaint({
        ...Scene.empty(100, 100),
        type: "test",
        defs: { fills },
        marks: [{
          _tag: "Rect",
          id: "a",
          role: "node",
          x: 10,
          y: 10,
          width: 40,
          height: 40,
          transform: [0.843891, 0, 0, 0.843891, 0, 0],
          paint: { stroke: "sky", strokeWidth: 2, strokeScaling: "fixed" }
        }]
      }, Look.standard)
      const doc = parse(yield* server((h) => DiagramView(h, scene)))
      const mark = doc.querySelector(`[data-mark="a"]`)
      expect(Array.map(["stroke", "stroke-width", "vector-effect", "transform"], (k) => mark?.getAttribute(k))).toEqual(
        [
          `url(#${doc.querySelector("defs > [id]")?.id})`,
          "2",
          "non-scaling-stroke",
          "matrix(0.843891 0 0 0.843891 0 0)"
        ]
      )
    })))
})
