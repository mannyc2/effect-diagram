/**
 * The workbench page's script (`src/dev/workbench/script.ts`), run for real: the page `Page.render` makes, loaded in a
 * happy-dom `Window` with its scripts off, and the `SCRIPT` string evaluated in it over stand-ins for `fetch`,
 * `EventSource` and `requestAnimationFrame` that the test answers by hand. Nothing reaches the network.
 *
 * Covered: the flamegraph's allowlist against the ways an SVG can run, load or shadow something; the scrubber, its
 * vectors and rays; keyboard focus through a choice; the slice asked of the API (a late or failed reply for a box no
 * longer chosen, a reply that is not JSON, slices made stale by live entries); the live tail (where it starts, the
 * passes it keeps, lines that are not JSON); and the waterfall, the A/B view and the links of sections not shown.
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import {
  type Element,
  type HTMLButtonElement,
  type HTMLInputElement,
  type HTMLSelectElement,
  type SVGElement,
  Window
} from "happy-dom"
import * as Page from "../../src/dev/workbench/page.ts"
import * as Report from "../../src/dev/workbench/report.ts"
import { SCRIPT } from "../../src/dev/workbench/script.ts"

const T0 = 1_700_000_000_000

/** The most passes the page keeps, read from the script so the test follows it. */
const KEPT_FRAMES = Number(/var KEPT_FRAMES = (\d+);/.exec(SCRIPT)?.[1])

// ── Runs ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

const box = (id: string, x: number, y: number, w = 10, h = 10): Observe.Box => ({ id, x, y, w, h })

const spanned = (span: string | undefined) => (span === undefined ? {} : { trace: "t1", span })

const pass = (
  seq: number,
  stage: string,
  n: number,
  boxes: ReadonlyArray<Observe.Box>,
  span?: string
): Observe.Entry => ({ seq, at: T0 + seq, ...spanned(span), event: { _tag: "PassSnapshot", stage, pass: n, boxes } })

const detour = (seq: number, rays: ReadonlyArray<number>, span?: string): Observe.Entry => ({
  seq,
  at: T0 + seq,
  ...spanned(span),
  event: { _tag: "DetourStep", edge: `e${seq}`, tries: 2, exhausted: false, obstacles: 1, rays }
})

const runOf = (
  entries: ReadonlyArray<Observe.Entry>,
  spans: ReadonlyArray<Observe.SpanData> = [],
  run = "r1"
): Observe.TraceBundle => ({ version: 1, service: "test", run, started: T0, spans, entries, dropped: 0 })

const span = (id: string, ms: number, parent?: string): Observe.SpanData => ({
  name: `effect-diagram/${id}`,
  trace: "t1",
  id,
  ...(parent === undefined ? {} : { parent }),
  start: T0,
  ms,
  ok: true,
  attrs: {}
})

/** Two boxes over two passes of one stage: `a` moved by (4, 3) and grew by (10, 6) in the second, `b` stayed. */
const MOVED = runOf([
  pass(0, "layout/x", 0, [box("a", 0, 0), box("b", 40, 0)], "s1"),
  pass(1, "layout/x", 1, [box("a", 4, 3, 20, 16), box("b", 40, 0)], "s1")
])

/** JSON as the stand-ins answer and the live tail sends it. */
const json = (value: unknown): string => JSON.stringify(value)

/** A URL's query parameters, the URL relative to the page. */
const paramsOf = (url: string | undefined) =>
  Result.getOrThrow(Url.fromString(url ?? "", "http://localhost:4000/")).searchParams

// ── The page, run ─────────────────────────────────────────────────────────────────────────────────────────────────────

interface Asked {
  readonly url: string
  readonly answer: (status: number, body: string) => void
  readonly fail: (error: Error) => void
}

interface Source {
  readonly url: string
  readonly emit: (type: string, data: string) => void
}

interface Opened {
  readonly window: Window
  readonly byId: (id: string) => Element
  readonly asked: Array<Asked>
  readonly sources: Array<Source>
  /** The callbacks the page asked `requestAnimationFrame` for and has not been given a frame yet. */
  readonly drawing: Array<() => void>
  /** The next frame: every callback asked for run. */
  readonly frame: () => void
}

/** A promise's callbacks run, and theirs: the queue drained before the next macrotask. */
const settle = Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)))

/**
 * The page of `report` in a fresh window, its script run over the stand-ins; `liveAt` is the body's `data-live-at`
 * (removed when undefined). The scope closes the window.
 */
const open = (report: Report.Report, liveAt?: string) =>
  Effect.gen(function*() {
    const html = yield* Page.render(report)
    const window = yield* Effect.acquireRelease(
      Effect.sync(() => new Window({ url: "http://localhost:4000/" })),
      (w) => Effect.promise(() => w.happyDOM.close())
    )
    window.document.write(html)
    if (liveAt === undefined) window.document.body.removeAttribute("data-live-at")
    else window.document.body.setAttribute("data-live-at", liveAt)
    const asked: Array<Asked> = []
    const sources: Array<Source> = []
    const drawing: Array<() => void> = []
    Object.assign(window, {
      fetch: (url: string) =>
        new Promise((resolve, reject) =>
          asked.push({
            url: `${url}`,
            answer: (status, body) =>
              resolve({
                ok: status >= 200 && status < 300,
                status,
                text: () => Promise.resolve(body),
                json: () => Promise.resolve().then(() => JSON.parse(body))
              }),
            fail: reject
          })
        ),
      EventSource: class {
        readonly listeners = new Map<string, Array<(event: { readonly data: string }) => void>>()
        readonly url: string
        constructor(url: string) {
          this.url = url
          sources.push({
            url,
            emit: (type, data) => Array.forEach(this.listeners.get(type) ?? [], (listener) => listener({ data }))
          })
        }
        addEventListener(type: string, listener: (event: { readonly data: string }) => void) {
          this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
        }
        close() {}
      },
      requestAnimationFrame: (callback: () => void) => drawing.push(callback)
    })
    window.eval(SCRIPT)
    const byId = (id: string): Element => {
      const found = window.document.getElementById(id)
      if (found === null) throw new Error(`the page has no #${id}`)
      return found
    }
    const frame = () => Array.forEach(drawing.splice(0), (callback) => callback())
    return { window, byId, asked, sources, drawing, frame } satisfies Opened
  })

const click = (page: Opened, element: Element) => element.dispatchEvent(new page.window.Event("click"))

/** The scene's box for a mark, as drawn now (each drawing makes new ones). */
const rectOf = (page: Opened, id: string): Element =>
  Option.getOrThrowWith(
    Array.findFirst(
      Array.fromIterable(page.byId("scene").querySelectorAll("rect.box")),
      (r) => String.split(r.querySelector("title")?.textContent ?? "", "\n")[0] === id
    ),
    () => new Error(`no box ${id} in the scene`)
  )

const button = (page: Opened, id: string) => page.byId(id) as unknown as HTMLButtonElement

const sliceReply = (target: string) =>
  json({
    target,
    found: true,
    steps: [{ node: 0, depth: 0, kind: "mark", label: target, detail: {} }],
    edges: [],
    more: 0,
    mermaid: "flowchart RL"
  })

/** An entry as the live tail sends it. */
const entryLine = (entry: Observe.Entry) => json({ _tag: "Entry", entry })

// ── The flamegraph's allowlist ────────────────────────────────────────────────────────────────────────────────────────

const svg = (body: string, attrs = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" class="ed-flame" ${attrs}>` +
  `<rect class="keep" width="1" height="1"/>${body}</svg>`

const BANNED = [
  "script",
  "foreignobject",
  "iframe",
  "object",
  "embed",
  "use",
  "image",
  "a",
  "animate",
  "set",
  "animatetransform",
  "animatemotion",
  "img",
  "body",
  "html",
  "filter"
]

/** What in a host could run, load, restyle the page or shadow one of its ids: nothing, when the allowlist holds. */
const dangers = (host: Element): ReadonlyArray<string> =>
  Array.flatMap(Array.fromIterable(host.querySelectorAll("*")), (el) => [
    ...(Array.contains(BANNED, String.toLowerCase(el.localName)) ? [`<${el.localName}>`] : []),
    ...Array.flatMap(Array.fromIterable(el.attributes), (a) => {
      const name = String.toLowerCase(a.name)
      const value = a.value ?? ""
      const local = /^url\(#ed-svg\d+-[\w-]+\)$/.test(value) || /^#ed-svg\d+-[\w-]+$/.test(value)
      return [
        ...(String.startsWith(name, "on") ? [`${name}= on <${el.localName}>`] : []),
        ...(name === "style" ? [`style= on <${el.localName}>`] : []),
        ...((String.endsWith(name, "href") || name === "src") && !local ? [`${name}="${value}"`] : []),
        ...(/url\s*\(/i.test(value) && !local ? [`${name}="${value}"`] : []),
        ...(/javascript:/i.test(value) ? [`${name}="${value}"`] : []),
        ...(name === "id" && !/^ed-svg\d+-/.test(value) ? [`id="${value}"`] : [])
      ]
    }),
    ...(el.localName === "style" &&
        (/url|@|\\|\/\*/i.test(el.textContent ?? "") ||
          !Array.every(
            String.split(el.textContent ?? "", "}"),
            (rule) => String.trim(rule) === "" || String.startsWith(String.trim(rule), ".ed-flame")
          ))
      ? [`<style>${el.textContent}</style>`]
      : [])
  ])

const VECTORS: ReadonlyArray<readonly [string, string]> = [
  ["script elements", svg(`<script>alert(1)</script><script href="https://evil.example/x.js"/>`)],
  [
    "event handlers, any case",
    svg(
      `<rect onclick="alert(1)" ONMOUSEOVER="alert(2)" onFocus="alert(3)" width="2" height="2"/>`,
      `onload="alert(0)"`
    )
  ],
  [
    "links out: javascript: and external hrefs, plain and xlink",
    svg(
      `<a href="javascript:alert(1)"><text>x</text></a><a xlink:href="https://evil.example/"><text>y</text></a>` +
        `<linearGradient id="g" href="https://evil.example/g.svg#g"/><linearGradient id="h" xlink:href="javascript:alert(1)"/>`
    )
  ],
  [
    "foreignObject and the HTML in it",
    svg(
      `<foreignObject width="10" height="10"><body xmlns="http://www.w3.org/1999/xhtml">` +
        `<img src="x" onerror="alert(1)"/><iframe src="javascript:alert(1)"></iframe></body></foreignObject>`
    )
  ],
  [
    "styles that load or reach outside the flamegraph",
    svg(
      `<rect style="fill:url(https://evil.example/a)" fill="url(https://evil.example/b)" stroke="URL(#g)" width="2" height="2"/>` +
        `<style>.ed-flame rect{fill:url(https://evil.example/c)}</style><style>@import "https://evil.example/d.css";</style>` +
        `<style>rect{fill:red}</style><style>.ed-flame text{fill:#111}/* } body { display:none */</style>` +
        `<style>.ed-flame text{fill:image-set("https://evil.example/e.png" 1x)}</style>`
    )
  ],
  [
    "animations that change an href or add a handler",
    svg(
      `<rect width="2" height="2"><animate attributeName="href" to="javascript:alert(1)"/>` +
        `<set attributeName="onclick" to="alert(1)"/></rect>` +
        `<g><animate attributeName="href" values="javascript:alert(1)"/><text>z</text></g>` +
        `<animateTransform attributeName="transform"/><animateMotion/>`
    )
  ],
  [
    "namespace and case tricks",
    svg(
      `<h:script xmlns:h="http://www.w3.org/1999/xhtml">alert(1)</h:script>` +
        `<h:iframe xmlns:h="http://www.w3.org/1999/xhtml" src="javascript:alert(1)"/>` +
        `<SCRIPT>alert(2)</SCRIPT><Script>alert(3)</Script>` +
        `<s:script xmlns:s="http://www.w3.org/2000/svg">alert(4)</s:script>`
    )
  ],
  [
    "embedded and referenced documents",
    svg(
      `<image href="https://evil.example/x.png" width="5" height="5"/><use href="https://evil.example/s.svg#x"/>` +
        `<use xlink:href="#g"/><iframe src="https://evil.example/"/><object data="https://evil.example/"/>` +
        `<embed src="https://evil.example/"/><filter id="f"><feImage href="https://evil.example/f.png"/></filter>`
    )
  ],
  [
    "urls spelled with character references and CSS escapes",
    svg(
      `<rect width="2" height="2" fill="&#117;rl(https://evil.example/e)" stroke="u\\72 l(https://evil.example/f)"/>`
    )
  ],
  ["ids that would shadow the page's", svg(`<g id="live-tail"/><g id="scene"/>`)]
]

describe("the workbench page's script (src/dev/workbench/script.ts): the flamegraph's allowlist", () => {
  it.effect.each(VECTORS)("copies nothing that runs, loads or shadows: %s", ([, hostile]) =>
    Effect.gen(function*() {
      const report = Report.make(runOf([], [span("draw", 5)]), { source: "run.ndjson" })
      const page = yield* open({ ...report, flame: hostile })
      const host = page.byId("flamegraph")
      // The SVG was read and copied, its harmless parts kept: the allowlist removed only what it had to.
      expect(host.querySelector("svg")?.getAttribute("class")).toBe("ed-flame")
      expect(host.querySelector("rect.keep")).not.toBeNull()
      expect(dangers(host)).toEqual([])
      // The page's own elements are still the ones its ids name.
      expect(page.byId("live-tail").localName).toBe("ul")
      expect(page.byId("scene").localName).toBe("div")
    }).pipe(Effect.scoped))

  it.effect("keeps local references, prefixed with the ids they name", () =>
    Effect.gen(function*() {
      const report = Report.make(runOf([], [span("draw", 5)]), { source: "run.ndjson" })
      const hostile = svg(
        `<clipPath id="ok"><rect width="1" height="1"/></clipPath><rect class="clipped" width="2" height="2" ` +
          `clip-path="url(#ok)" fill="hsl(10,80%,60%)" transform="translate(1,2)"/>`
      )
      const page = yield* open({ ...report, flame: hostile })
      const host = page.byId("flamegraph")
      const id = host.querySelector("clipPath")?.getAttribute("id") ?? ""
      expect(id).toMatch(/^ed-svg\d+-ok$/)
      const clipped = host.querySelector("rect.clipped")
      expect(clipped?.getAttribute("clip-path")).toBe(`url(#${id})`)
      expect(clipped?.getAttribute("fill")).toBe("hsl(10,80%,60%)")
      expect(clipped?.getAttribute("transform")).toBe("translate(1,2)")
    }).pipe(Effect.scoped))

  it.effect("shows the real flamegraph whole, its style sheet included, and cleans the A/B one too", () =>
    Effect.gen(function*() {
      const spans = [span("draw", 8), span("layout", 5, "draw"), span("paint", 2, "draw")]
      const against = { source: "after.ndjson", bundle: runOf([], spans, "r2") }
      const report = Report.make(runOf([], spans), { source: "run.ndjson", against })
      const page = yield* open({
        ...report,
        ...(report.ab === undefined ? {} : { ab: { ...report.ab, flame: svg(`<script>alert(1)</script>`) } })
      })
      const host = page.byId("flamegraph")
      const count = (text: string, tag: string) => String.split(text, `<${tag}`).length - 1
      expect(host.querySelectorAll("rect").length).toBe(count(report.flame, "rect"))
      expect(host.querySelectorAll("text").length).toBe(count(report.flame, "text"))
      expect(host.querySelectorAll("title").length).toBe(count(report.flame, "title"))
      const style = host.querySelector("style")?.textContent ?? ""
      expect(report.flame).toContain(`<style>${style}</style>`)
      expect(style).not.toBe("")
      expect(host.querySelector("svg")?.getAttribute("viewBox")).toMatch(/^0 0 \d+ \d+$/)
      const ab = page.byId("ab-view")
      expect(ab.querySelector(".flame rect.keep")).not.toBeNull()
      expect(dangers(ab)).toEqual([])
    }).pipe(Effect.scoped))

  it.effect("says so when the flamegraph is no SVG or does not parse", () =>
    Effect.gen(function*() {
      const report = Report.make(runOf([], [span("draw", 5)]), { source: "run.ndjson" })
      for (
        const text of [
          `<html xmlns="http://www.w3.org/1999/xhtml"><body><script>alert(1)</script></body></html>`,
          `<svg xmlns="http://www.w3.org/2000/svg"><rect></svg>`
        ]
      ) {
        const page = yield* open({ ...report, flame: text })
        const host = page.byId("flamegraph")
        expect(host.textContent).toBe("The flamegraph could not be read.")
        expect(host.querySelector("script")).toBeNull()
      }
    }).pipe(Effect.scoped))
})

// ── The scrubber ──────────────────────────────────────────────────────────────────────────────────────────────────────

describe("the workbench page's script: the pass scrubber", () => {
  it.effect("draws each moved box's centre from where it was, its change of size counted", () =>
    Effect.gen(function*() {
      const page = yield* open(Report.make(MOVED, { source: "run.ndjson" }))
      click(page, page.byId("next"))
      const vectors = Array.fromIterable(page.byId("scene").querySelectorAll("line.vector"))
      // `a` went from (0, 0, 10, 10) to (4, 3, 20, 16): its centre from (5, 5) to (4 + 10, 3 + 8) = (14, 11).
      expect(Array.map(vectors, (v) => Array.map(["x1", "y1", "x2", "y2"], (k) => Number(v.getAttribute(k))))).toEqual([
        [5, 5, 14, 11]
      ])
    }).pipe(Effect.scoped))

  it.effect("draws a detour's rays over the next pass of its span alone, and frames the stage around them", () =>
    Effect.gen(function*() {
      const run = runOf([
        pass(0, "layout/x", 0, [box("a", 0, 0)], "s1"),
        detour(1, [0, 0, 500, 400], "s1"),
        pass(2, "layout/compose", 1, [box("a", 0, 0)], "s1"),
        pass(3, "draw/pass", 1, [box("a", 0, 0)], "s1"),
        detour(4, [20, 20, 30, 30]),
        pass(5, "layout/compose", 1, [box("b", 0, 0)]),
        pass(6, "draw/pass", 1, [box("b", 0, 0)])
      ])
      const page = yield* open(Report.make(run, { source: "run.ndjson" }))
      const seen: Array<ReadonlyArray<ReadonlyArray<number>>> = []
      const views: Array<string | null> = []
      for (let i = 0; i < 5; i++) {
        const scene = page.byId("scene")
        views.push(scene.querySelector("svg")?.getAttribute("viewBox") ?? null)
        seen.push(
          Array.map(
            Array.fromIterable(scene.querySelectorAll("line.ray")),
            (l) => Array.map(["x1", "y1", "x2", "y2"], (k) => Number(l.getAttribute(k)))
          )
        )
        click(page, page.byId("next"))
      }
      // Passes #0, #2, #3, #5, #6: the span's ray over #2 alone, the span-less one over #5 alone.
      expect(seen).toEqual([[], [[0, 0, 500, 400]], [], [[20, 20, 30, 30]], []])
      // layout/compose's boxes reach (10, 10), its rays (500, 400): padded by max(10, 3% of 500) = 15.
      expect(views[1]).toBe("-15 -15 530 430")
      expect(views[3]).toBe("-15 -15 530 430")
      expect(page.byId("frame-info").textContent).toContain("1 boxes, 0 routes, 0 moved")
    }).pipe(Effect.scoped))

  it.effect("keeps the keyboard's focus on the box chosen from it", () =>
    Effect.gen(function*() {
      const page = yield* open(Report.make(MOVED, { source: "run.ndjson" }))
      ;(rectOf(page, "a") as unknown as SVGElement).focus()
      rectOf(page, "a").dispatchEvent(new page.window.KeyboardEvent("keydown", { key: "Enter", cancelable: true }))
      const focused = page.window.document.activeElement
      expect(focused?.isConnected).toBe(true)
      expect(focused?.getAttribute("data-id")).toBe("a")
      expect(focused?.getAttribute("class")).toContain("selected")
      expect(page.byId("slice-target").textContent).toBe("a")
      expect(page.byId("slice").textContent).toContain("causes")
    }).pipe(Effect.scoped))

  it.effect("disables Prev, Next, Play and the scrubber when there is no pass", () =>
    Effect.gen(function*() {
      const page = yield* open(Report.make(runOf([]), { source: "run.ndjson" }))
      expect(Array.map(["prev", "next", "play", "scrub"], (id) => button(page, id).disabled)).toEqual([
        true,
        true,
        true,
        true
      ])
      expect(page.byId("scene").textContent).toContain("No passes recorded")
      const moved = yield* open(Report.make(MOVED, { source: "run.ndjson" }))
      expect(Array.map(["prev", "next", "play", "scrub"], (id) => button(moved, id).disabled)).toEqual([
        false,
        false,
        false,
        false
      ])
    }).pipe(Effect.scoped))
})

// ── Slices asked of the API ───────────────────────────────────────────────────────────────────────────────────────────

describe("the workbench page's script: the slice of a chosen box", () => {
  it.effect("shows the answer for the box chosen last: a late reply or error for one chosen before it is not shown", () =>
    Effect.gen(function*() {
      const page = yield* open(Report.make(MOVED, { source: "run.ndjson", served: true }))
      click(page, rectOf(page, "a"))
      click(page, rectOf(page, "b"))
      expect(Array.map(page.asked, (a) => paramsOf(a.url).get("target"))).toEqual(["a", "b"])
      page.asked[1]?.answer(200, sliceReply("b"))
      yield* settle
      expect(page.byId("slice").textContent).toContain("1 causes")
      page.asked[0]?.answer(500, json({ detail: "a failed" }))
      yield* settle
      expect(page.byId("slice").textContent).toContain("1 causes")
      expect(page.byId("slice").querySelector(".error")).toBeNull()
      click(page, rectOf(page, "a"))
      page.asked[2]?.fail(new Error("offline"))
      click(page, rectOf(page, "b"))
      yield* settle
      expect(page.byId("slice").textContent).toContain("1 causes")
    }).pipe(Effect.scoped))

  it.effect("tells a problem's detail, and a reply that is not JSON by its status", () =>
    Effect.gen(function*() {
      const page = yield* open(Report.make(MOVED, { source: "run.ndjson", served: true }))
      const shown = Effect.map(settle, () => page.byId("slice").querySelector(".error")?.textContent)
      click(page, rectOf(page, "a"))
      page.asked[0]?.answer(502, "<html><body>Bad gateway</body></html>")
      expect(yield* shown).toBe("The slice could not be answered (HTTP 502).")
      click(page, rectOf(page, "b"))
      page.asked[1]?.answer(400, json({ detail: "limit must be at least 1" }))
      expect(yield* shown).toBe("limit must be at least 1")
      click(page, rectOf(page, "a"))
      page.asked[2]?.answer(200, "not json")
      expect(yield* shown).toBe("The slice could not be answered (HTTP 200).")
    }).pipe(Effect.scoped))

  it.effect("asks again for a slice it kept once live entries have come", () =>
    Effect.gen(function*() {
      const page = yield* open(Report.make(MOVED, { source: "run.ndjson", served: true, live: true }))
      click(page, rectOf(page, "a"))
      page.asked[0]?.answer(200, sliceReply("a"))
      yield* settle
      click(page, rectOf(page, "b"))
      page.asked[1]?.answer(200, sliceReply("b"))
      yield* settle
      click(page, rectOf(page, "a"))
      expect(page.asked).toHaveLength(2)
      page.sources[0]?.emit("entry", entryLine({ seq: 9, at: T0, event: { _tag: "CacheOp", cache: "c", op: "hit" } }))
      click(page, rectOf(page, "b"))
      expect(page.asked).toHaveLength(3)
    }).pipe(Effect.scoped))
})

// ── The live tail ─────────────────────────────────────────────────────────────────────────────────────────────────────

describe("the workbench page's script: the live tail", () => {
  it.effect("tails from the byte the page was made at, when the body says a valid one", () =>
    Effect.gen(function*() {
      const report = Report.make(MOVED, { source: "run.ndjson", served: true, live: true })
      const at = paramsOf
      const told = yield* open(report, "1234")
      expect(told.sources).toHaveLength(1)
      expect(at(told.sources[0]?.url).get("at")).toBe("1234")
      expect(at(told.sources[0]?.url).get("from")).toBe("run.ndjson")
      for (const bad of [undefined, "", "12x", "-1", "1e3", "9007199254740993"]) {
        const page = yield* open(report, bad)
        expect(at(page.sources[0]?.url).has("at")).toBe(false)
      }
    }).pipe(Effect.scoped))

  it.effect("keeps the newest passes and lines, drawn once a frame", () =>
    Effect.gen(function*() {
      const page = yield* open(Report.make(MOVED, { source: "run.ndjson", served: true, live: true }))
      click(page, page.byId("next"))
      const more = KEPT_FRAMES + 60
      for (let i = 0; i < more; i++) {
        page.sources[0]?.emit("entry", entryLine(pass(10 + i, "layout/x", 2 + i, [box("a", i, 0)], "s1")))
      }
      // One frame asked for, and nothing drawn before it comes.
      expect(page.drawing).toHaveLength(1)
      expect(page.byId("live-tail").childElementCount).toBe(0)
      expect(page.byId("frame-info").textContent).toContain("2 of 2")
      page.frame()
      expect((page.byId("scrub") as unknown as HTMLInputElement).max).toBe(`${KEPT_FRAMES - 1}`)
      // On the last pass, it followed the newest; the oldest went past KEPT_FRAMES.
      expect(page.byId("frame-info").textContent).toContain(
        `entry #${10 + more - 1} in span s1: ${KEPT_FRAMES} of ${KEPT_FRAMES}`
      )
      expect(page.byId("live-tail").childElementCount).toBe(50)
      expect(page.byId("live-tail").firstElementChild?.textContent).toContain(`#${10 + more - 1} PassSnapshot`)
      expect(page.byId("live-counts").textContent).toBe(`0 spans and ${more} entries since the page was made.`)
      // The newest pass moved `a` by 1 from the one before it.
      expect(page.byId("scene").querySelectorAll("rect.moved").length).toBe(1)
      expect(page.drawing).toHaveLength(0)
    }).pipe(Effect.scoped))

  it.effect("stays on the pass shown when it is not the last", () =>
    Effect.gen(function*() {
      const page = yield* open(Report.make(MOVED, { source: "run.ndjson", served: true, live: true }))
      for (let i = 0; i < 10; i++) {
        page.sources[0]?.emit("entry", entryLine(pass(10 + i, "layout/x", 2 + i, [box("a", i, 0)], "s1")))
      }
      page.frame()
      expect(page.byId("frame-info").textContent).toContain("entry #0 in span s1: 1 of 12")
    }).pipe(Effect.scoped))

  it.effect("passes over lines that are not JSON or not what their event says", () =>
    Effect.gen(function*() {
      const page = yield* open(Report.make(MOVED, { source: "run.ndjson", served: true, live: true }))
      const source = page.sources[0]
      source?.emit("entry", "{not json")
      source?.emit("entry", "null")
      source?.emit("entry", json({ _tag: "Entry", entry: null }))
      source?.emit("span", "[1, 2")
      source?.emit("span", json({ _tag: "Span", span: "a string" }))
      source?.emit("header", "}")
      source?.emit("footer", "")
      source?.emit("entry", entryLine({ seq: 5, at: T0, event: { _tag: "CacheOp", cache: "c", op: "hit" } }))
      page.frame()
      expect(page.byId("live-counts").textContent).toBe("0 spans and 1 entries since the page was made.")
      expect(page.byId("live-tail").textContent).toContain("#5 CacheOp")
    }).pipe(Effect.scoped))

  it.effect("goes back to every stage when the stage chosen has left the passes kept", () =>
    Effect.gen(function*() {
      const page = yield* open(Report.make(MOVED, { source: "run.ndjson", served: true, live: true }))
      const stage = page.byId("stage") as unknown as HTMLSelectElement
      stage.value = "layout/x"
      stage.dispatchEvent(new page.window.Event("change"))
      for (let i = 0; i < KEPT_FRAMES; i++) {
        page.sources[0]?.emit("entry", entryLine(pass(10 + i, "layout/new", i, [box("a", i, 0)], "s2")))
      }
      page.frame()
      expect(stage.value).toBe("")
      expect(Array.map(Array.fromIterable(stage.querySelectorAll("option")), (o) => o.getAttribute("value"))).toEqual([
        "",
        "layout/new"
      ])
      expect(page.byId("scene").querySelector("svg")?.getAttribute("aria-label")).toBe(
        `layout/new pass ${KEPT_FRAMES - 1}`
      )
    }).pipe(Effect.scoped))
})

// ── The rest of the page ──────────────────────────────────────────────────────────────────────────────────────────────

describe("the workbench page's script: the waterfall, the A/B view and the sections", () => {
  it.effect("leaves room for the longest time and draws no own time where a span has none", () =>
    Effect.gen(function*() {
      const report = Report.make(runOf([]), { source: "run.ndjson" })
      const page = yield* open({
        ...report,
        critical: {
          ms: 1_234_567.8,
          steps: [
            { id: "s1", name: "root", start: 0, ms: 1_234_567.8, self: 0 },
            { id: "s2", name: "child", start: 0, ms: 1_234_567.8, self: 1_234_567.8 }
          ]
        }
      })
      const fall = page.byId("critical-path")
      expect(fall.querySelectorAll("rect.wf-self").length).toBe(1)
      const width = Number(String.split(fall.querySelector("svg")?.getAttribute("viewBox") ?? "", " ")[2])
      const labels = Array.fromIterable(fall.querySelectorAll("text.wf-ms"))
      expect(Array.map(labels, (t) => t.textContent)).toEqual(["1234567.8", "1234567.8"])
      // 11 px digits are under 7 px wide: each time ends inside the drawing.
      for (const t of labels) {
        expect(Number(t.getAttribute("x")) + 7 * (t.textContent ?? "").length).toBeLessThanOrEqual(width)
      }
    }).pipe(Effect.scoped))

  it.effect("writes a negative time to a tenth beyond 10 ms, as a positive one", () =>
    Effect.gen(function*() {
      const against = { source: "after.ndjson", bundle: runOf([], [span("draw", 4)], "r2") }
      const report = Report.make(runOf([], [span("draw", 8)]), { source: "run.ndjson", against })
      const ab = report.ab
      expect(ab).toBeDefined()
      if (ab === undefined) return
      const summary = (ms: number) => ({ n: 3, mean: ms, median: ms, p90: ms, p99: ms, min: ms, max: ms, mad: 0 })
      const comparison = {
        name: "effect-diagram/draw",
        a: summary(80),
        b: summary(30),
        deltaPct: -62.5,
        test: { u: 0, z: -2, p: 0.04 },
        cliff: { delta: -1, magnitude: "large" as const },
        ci: { estimate: -50, lo: -55.24, hi: -5, level: 0.95 },
        verdict: "faster" as const,
        bimodal: { a: false, b: false }
      }
      const page = yield* open({ ...report, ab: { ...ab, comparisons: [comparison] } })
      expect(page.byId("ab-view").querySelector("tbody")?.textContent).toContain("[-55.2, -5.000]")
    }).pipe(Effect.scoped))

  it.effect("hides the links of the sections it hides", () =>
    Effect.gen(function*() {
      const link = (page: Opened, id: string) =>
        (page.window.document.querySelector(`nav a[href="#${id}"]`) as unknown as HTMLButtonElement).hidden
      const alone = yield* open(Report.make(MOVED, { source: "run.ndjson" }))
      expect([link(alone, "ab"), link(alone, "live"), link(alone, "passes")]).toEqual([true, true, false])
      expect((alone.byId("ab") as unknown as HTMLButtonElement).hidden).toBe(true)
      const against = { source: "after.ndjson", bundle: MOVED }
      const both = yield* open(Report.make(MOVED, { source: "run.ndjson", against, served: true, live: true }))
      expect([link(both, "ab"), link(both, "live")]).toEqual([false, false])
    }).pipe(Effect.scoped))
})
