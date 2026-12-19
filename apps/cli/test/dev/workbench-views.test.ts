/**
 * The views the workbench's page draws of one observed run (`observedRun`), end to end: its report made, its page
 * rendered, its script run (`./workbench-page.ts`). The scrubber's overlays (the R-tree's bounds, the pins, the geometry
 * diff) and its lint stage, the seed a slice ends in, the swimlanes and the curves; what a live pass does to them; and
 * that a run whose every name is markup makes none.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import type { Element, HTMLInputElement, HTMLSelectElement, SVGElement } from "happy-dom"
import * as Report from "../../src/dev/workbench/report.ts"
import { SCRIPT } from "../../src/dev/workbench/script.ts"
import { observedRun } from "./workbench-fixtures.ts"
import { click, open, type Opened } from "./workbench-page.ts"

const reportOf = (options: Partial<Report.Options> = {}, bundle = observedRun("before")) =>
  Report.make(bundle, { source: "before.ndjson", ...options })

const all = (host: Element, selector: string): ReadonlyArray<Element> =>
  Array.fromIterable(host.querySelectorAll(selector))

const numbers = (e: Element, names: ReadonlyArray<string>): ReadonlyArray<number> =>
  Array.map(names, (name) => Number(e.getAttribute(name)))

/** A checkbox of the page set, as a person does. */
const check = (page: Opened, id: string, on: boolean) => {
  ;(page.byId(id) as unknown as HTMLInputElement).checked = on
  page.byId(id).dispatchEvent(new page.window.Event("change"))
}

/** The element a key names (`box:a`, `pin:a`, `lint:0`, `span:1:0`), in the drawing as it is now. */
const keyed = (page: Opened, key: string): Element =>
  Option.getOrThrowWith(
    Array.findFirst(
      Array.fromIterable(page.window.document.querySelectorAll("[data-focus]")),
      (e) => e.getAttribute("data-focus") === key
    ),
    () => new Error(`nothing is keyed ${key}`)
  )

const pinsOf = (page: Opened) => Array.map(all(page.byId("scene"), "g.pin"), (e) => e.getAttribute("data-focus"))

const info = (page: Opened) => page.byId("frame-info").textContent

describe("the workbench page's overlays (src/dev/workbench/scriptOverlays.ts)", () => {
  it.effect("draws the R-tree's bounds only when asked, as the report holds them", () =>
    Effect.gen(function*() {
      const report = reportOf()
      const page = yield* open(report)
      expect(all(page.byId("scene"), ".bound")).toHaveLength(0)
      check(page, "show-rtree", true)
      const bounds = report.rtreeBounds[0]?.bounds ?? []
      const drawn = all(page.byId("scene"), "rect.bound")
      expect(Array.map(drawn, (r) => numbers(r, ["x", "y", "width", "height"]))).toEqual(
        Array.map(bounds, (b) => [b.x, b.y, b.w, b.h])
      )
      expect(all(page.byId("scene"), "rect.bound.leaf")).toHaveLength(Array.filter(bounds, (b) => b.leaf).length)
      expect(info(page)).toContain(`R-tree: ${bounds.length} bounds in 2 levels`)
      check(page, "show-rtree", false)
      expect(all(page.byId("scene"), ".bound")).toHaveLength(0)
    }).pipe(Effect.scoped))

  it.effect("pins each mark with a problem; a pin pressed chooses its mark, says the problem and opens its slice", () =>
    Effect.gen(function*() {
      const page = yield* open(reportOf())
      expect(pinsOf(page)).toEqual(["pin:edges/n0->n1", "pin:nodes/n1"])
      // At the mark's top right corner.
      expect(numbers(Option.getOrThrow(Array.head(all(keyed(page, "pin:nodes/n1"), "circle"))), ["cx", "cy"])).toEqual([
        260,
        0
      ])
      ;(keyed(page, "pin:nodes/n1") as unknown as SVGElement).focus()
      keyed(page, "pin:nodes/n1").dispatchEvent(
        new page.window.KeyboardEvent("keydown", { key: "Enter", cancelable: true })
      )
      expect(page.window.document.activeElement?.getAttribute("data-focus")).toBe("pin:nodes/n1")
      expect(keyed(page, "box:nodes/n1").getAttribute("class")).toContain("selected")
      expect(page.byId("problems").textContent).toContain("the rule warm could not set fill on nodes/n1")
      expect(page.byId("slice-target").textContent).toBe("nodes/n1")
      expect(page.byId("slice").textContent).toContain("draw/paint #1")
      // A line's problem, and a mark that has none.
      click(page, keyed(page, "pin:edges/n0->n1"))
      expect(page.byId("problems").textContent).toContain("no way round 4 obstacles in 12 tries")
      click(page, keyed(page, "box:nodes/n2"))
      expect(page.byId("problems").textContent).toBe("The run tells of no problem on nodes/n2.")
      check(page, "show-pins", false)
      expect(pinsOf(page)).toEqual([])
    }).pipe(Effect.scoped))

  it.effect("ends the scrubber at the lint stage: its marks marked, its checks and problems listed", () =>
    Effect.gen(function*() {
      const page = yield* open(reportOf())
      const stage = page.byId("stage") as unknown as HTMLSelectElement
      expect(Array.map(all(page.byId("stage"), "option"), (o) => o.getAttribute("value"))).toEqual([
        "",
        "draw/paint",
        "draw/pass",
        "lint"
      ])
      expect((page.byId("scrub") as unknown as HTMLInputElement).max).toBe("2")
      stage.value = "lint"
      stage.dispatchEvent(new page.window.Event("change"))
      expect(page.byId("scene").querySelector("svg")?.getAttribute("aria-label")).toBe("lint pass 1")
      expect(Array.map(all(page.byId("scene"), "rect.problem"), (r) => r.getAttribute("data-id"))).toEqual(["nodes/n1"])
      expect(info(page)).toContain("0 errors, 4 warnings, 0 notes; 2 located on a mark")
      const rows = Array.map(
        all(page.byId("frame-info"), "table:last-of-type tbody tr"),
        (r) => Array.map(all(r, "td"), (c) => c.textContent)
      )
      expect(Array.map(rows, (r) => [r[0], r[1], r[2], r[4]])).toEqual([
        ["warning", "exhausted-detour", "1", "edges/n0->n1"],
        ["warning", "overlap", "2", "not located"],
        ["warning", "unhonored", "1", "nodes/n1"]
      ])
      click(page, keyed(page, "lint:2"))
      expect(page.byId("slice-target").textContent).toBe("nodes/n1")
      expect(info(page)).toContain("Lint of the last scene")
    }).pipe(Effect.scoped))

  it.effect("draws the diff from the pass before: where each box was, an arrow, the added and the removed", () =>
    Effect.gen(function*() {
      const page = yield* open(reportOf())
      check(page, "show-diff", true)
      expect(info(page)).toContain("No diff is held for this pass")
      click(page, page.byId("next"))
      const scene = page.byId("scene")
      expect(Array.map(all(scene, ".diff-before"), (r) => numbers(r, ["x", "y", "width", "height"]))).toEqual([
        [160, 0, 100, 50],
        [180, 15, 60, 20]
      ])
      const [arrow] = all(scene, ".diff-arrow")
      const [line] = arrow === undefined ? [] : all(arrow, "line")
      const [head] = arrow === undefined ? [] : all(arrow, "polygon")
      // From the middle of nodes/n1 in the pass before, (210, 25), to its middle now, (234, 37): the head's tip.
      expect(line === undefined ? [] : numbers(line, ["x1", "y1"])).toEqual([210, 25])
      expect(head?.getAttribute("points")).toMatch(/^234,37 /)
      expect(Array.map(all(scene, ".diff-added"), (r) => r.textContent)).toEqual(["title added"])
      expect(Array.map(all(scene, ".diff-removed"), (r) => r.textContent)).toEqual(["legend removed"])
      expect(info(page)).toContain(
        "From entry #7 to #10: 2 moved (up to 24 px), 1 added, 1 removed, 14 unchanged. Largest change 24.000 px."
      )
      check(page, "show-diff", false)
      expect(all(page.byId("scene"), ".diff-arrow, .diff-before")).toHaveLength(0)
    }).pipe(Effect.scoped))

  it.effect("draws two runs' last scenes compared in the A/B view, or says a run has none", () =>
    Effect.gen(function*() {
      const against = { source: "after.ndjson", bundle: observedRun("after", 60) }
      const page = yield* open(reportOf({ against }))
      const view = page.byId("ab-view")
      expect(all(view, "svg.scene rect.box.still")).toHaveLength(17)
      expect(all(view, ".diff-arrow")).toHaveLength(2)
      expect(view.textContent).toContain("draw/paint #10 of A to draw/paint #10 of B: 2 moved (up to 36 px)")
      const none = { source: "none.ndjson", bundle: { ...observedRun("none"), entries: [] } }
      expect((yield* open(reportOf({ against: none }))).byId("ab-view").textContent).toContain(
        "One of the runs holds no pass"
      )
    }).pipe(Effect.scoped))
})

describe("the workbench page's slice: the seed it ends in", () => {
  it.effect("says the seed first and last, with the command that draws it again", () =>
    Effect.gen(function*() {
      const page = yield* open(reportOf())
      click(page, keyed(page, "box:nodes/n3"))
      const slice = page.byId("slice")
      expect(slice.querySelector(".seed")?.textContent).toContain(
        "Seed 910001 is the root of this slice, drawn for the law stable, type flowchart."
      )
      expect(slice.querySelector(".seed code")?.textContent).toBe(
        "bun run soak --seeds 1 --from 910001 --types flowchart"
      )
      const rows = all(slice, "tbody tr")
      expect(rows[rows.length - 1]?.querySelector(".kind-seed")?.textContent).toBe("seed")
    }).pipe(Effect.scoped))

  it.effect("gives no command from a seed or a type that is not a plain word", () =>
    Effect.gen(function*() {
      const bundle = observedRun("odd")
      const seeded = (attrs: Observe.Attrs) => ({
        ...bundle,
        spans: Array.map(bundle.spans, (s) => (s.id === "law" ? { ...s, attrs } : s))
      })
      const commandOf = (attrs: Observe.Attrs) =>
        Effect.map(open(reportOf({}, seeded(attrs))), (page) => {
          click(page, keyed(page, "box:nodes/n3"))
          return page.byId("slice").querySelector(".seed code")?.textContent
        })
      expect(yield* commandOf({ law: "l", seed: "1; rm -rf ~", type: "pie" })).toBeUndefined()
      expect(yield* commandOf({ law: "l", seed: 7, type: "pie; rm -rf ~" })).toBe("bun run soak --seeds 1 --from 7")
      expect(yield* commandOf({ seed: 7 })).toBeUndefined()
    }).pipe(Effect.scoped))
})

describe("the workbench page's panels (src/dev/workbench/scriptPanels.ts)", () => {
  it.effect("draws a lane for each part and fiber, the span that never ended, and the links between", () =>
    Effect.gen(function*() {
      const page = yield* open(reportOf())
      const lanes = page.byId("swimlanes")
      expect(Array.map(all(lanes, "text.lane-label title"), (t) => t.textContent)).toEqual([
        "board #9",
        "drag #8",
        "draw #1",
        "layout #1",
        "render #1",
        "render #7",
        "testing #1"
      ])
      expect(Array.map(all(lanes, ".lane-span.open"), (g) => g.getAttribute("data-span"))).toEqual(["hung"])
      expect(Array.map(all(lanes, ".lane-span.failed"), (g) => g.getAttribute("data-span"))).toEqual(["sync"])
      expect(Array.map(all(lanes, ".flow"), (g) => g.getAttribute("data-flow"))).toEqual([
        "render.worker",
        "drag.pointer",
        "eventlog.outbox",
        "fork"
      ])
      expect(page.byId("lane-summary").textContent).toContain("1 spans began and never ended")
      const worker = Option.getOrThrow(Array.head(all(lanes, "[data-span=worker]")))
      click(page, worker)
      expect(page.byId("lane-detail").textContent).toContain(
        "effect-diagram/Png/worker in render #7: 40.0 ms to 55.0 ms"
      )
      expect(page.byId("lane-detail").querySelector("tbody")?.textContent).toContain("render.worker")
    }).pipe(Effect.scoped))

  it.effect("shows one part's lanes when one is chosen, and no links when they are put away", () =>
    Effect.gen(function*() {
      const page = yield* open(reportOf())
      const lanes = page.byId("swimlanes")
      const part = page.byId("lane-part") as unknown as HTMLSelectElement
      part.value = "render"
      part.dispatchEvent(new page.window.Event("change"))
      expect(Array.map(all(lanes, ".lane-span"), (g) => g.getAttribute("data-span"))).toEqual(["write", "worker"])
      // Only the link whose two ends are shown.
      expect(Array.map(all(lanes, ".flow"), (g) => g.getAttribute("data-flow"))).toEqual(["render.worker"])
      check(page, "show-flows", false)
      expect(all(lanes, ".flow")).toHaveLength(0)
    }).pipe(Effect.scoped))

  it.effect("draws each curve with its axes, its least, greatest and last values, and each point's words", () =>
    Effect.gen(function*() {
      const page = yield* open(reportOf())
      const [figure, ...more] = all(page.byId("curves"), "figure")
      expect(more).toHaveLength(0)
      expect(figure?.querySelector("figcaption")?.textContent).toBe("layout/stress stress span layout")
      expect(figure?.textContent).toContain("min 95.5, max 900, final 95.5 stress over 5 points")
      expect(figure?.querySelectorAll("line.axis").length).toBe(2)
      const points = String.split(figure?.querySelector("polyline")?.getAttribute("points") ?? "", " ")
      expect(points).toHaveLength(5)
      expect(points[0]).toBe("56.0,12.0")
      expect(points[4]).toBe("310.0,112.0")
      expect(figure?.querySelector("circle title")?.textContent).toBe("step 0: 900 stress\nround 0, 8 moved")
    }).pipe(Effect.scoped))

  it.effect("says so when a run has no spans, no series and no checks", () =>
    Effect.gen(function*() {
      const empty = { ...observedRun("empty"), spans: [], entries: [], breadcrumbs: [] }
      const page = yield* open(reportOf({}, empty))
      expect(page.byId("swimlanes").textContent).toBe("No spans.")
      expect((page.byId("lane-controls") as unknown as HTMLInputElement).hidden).toBe(true)
      expect(page.byId("curves").textContent).toContain("No series of two points or more")
      expect(all(page.byId("stage"), "option")).toHaveLength(1)
    }).pipe(Effect.scoped))
})

const lineOf = Schema.encodeEffect(Observe.BundleLineJson)

describe("the workbench page's views of a live run", () => {
  it.effect("takes the lint stage away when a newer pass comes, and draws that pass's diff", () =>
    Effect.gen(function*() {
      const bundle = observedRun("live")
      const page = yield* open(reportOf({ served: true, live: true }, bundle))
      click(page, page.byId("next"))
      click(page, page.byId("next"))
      expect(info(page)).toContain("Lint of the last scene")
      check(page, "show-diff", true)
      check(page, "show-rtree", true)
      const entry: Observe.Entry = {
        seq: 99,
        at: bundle.started + 99,
        trace: "t1",
        span: "draw",
        event: {
          _tag: "PassSnapshot",
          stage: "draw/paint",
          pass: 2,
          boxes: [{ id: "nodes/n0", x: 30, y: 40, w: 100, h: 50 }, { id: "late", x: 0, y: 0, w: 5, h: 5 }]
        }
      }
      page.sources[0]?.emit("entry", yield* lineOf({ _tag: "Entry", entry }))
      const [breadcrumb] = bundle.breadcrumbs ?? []
      if (breadcrumb !== undefined) {
        page.sources[0]?.emit("breadcrumb", yield* lineOf({ _tag: "Breadcrumb", breadcrumb }))
      }
      page.sources[0]?.emit("breadcrumb", "{not json")
      page.frame()
      expect(all(page.byId("stage"), "option")).toHaveLength(3)
      expect(info(page)).toContain("draw/paint pass 2, entry #99 in span draw: 3 of 3")
      expect(info(page)).toContain("From the pass before to #99: 1 moved, 1 added, 16 removed, 0 unchanged")
      expect(info(page)).toContain("No R-tree bounds are held for this pass.")
      expect(all(page.byId("scene"), ".diff-removed")).toHaveLength(16)
      expect(page.byId("live-tail").textContent).toContain("began effect-diagram/board/commit")
    }).pipe(Effect.scoped))
})

describe("the workbench page's views make no markup of what a run says", () => {
  const MARKUP = `<img src=x onerror="alert(1)">`

  /** A run whose names, ids, rules, seeds and attributes are markup wherever they may be any text. */
  const hostile = (): Observe.TraceBundle => {
    const bundle = observedRun(MARKUP)
    return {
      ...bundle,
      spans: Array.map(bundle.spans, (s) => ({
        ...s,
        name: `effect-diagram/${MARKUP}/${s.name}`,
        fiber: MARKUP,
        attrs: s.id === "law" ? { law: MARKUP, seed: MARKUP, type: MARKUP } : { subsystem: MARKUP },
        ...(s.links === undefined ? {} : { links: Array.map(s.links, (l) => ({ ...l, attrs: { "ed.link": MARKUP } })) })
      })),
      entries: Array.map(bundle.entries, (entry): Observe.Entry => {
        const e = entry.event
        switch (e._tag) {
          case "PassSnapshot":
            return {
              ...entry,
              event: { ...e, boxes: Array.map(e.boxes, (b) => ({ ...b, id: `${MARKUP}${b.id}`, part: MARKUP })) }
            }
          case "EngineRound":
            return { ...entry, event: { ...e, engine: MARKUP, phase: MARKUP } }
          case "RuleEval":
            return { ...entry, event: { ...e, rule: MARKUP, target: `${MARKUP}nodes/n1`, property: MARKUP } }
          case "WideEvent":
            return e.unit === "draw" ? entry : {
              ...entry,
              event: { ...e, fields: { code: MARKUP, message: MARKUP, mark: `${MARKUP}nodes/n2` } }
            }
          default:
            return entry
        }
      }),
      breadcrumbs: Array.map(bundle.breadcrumbs ?? [], (b) => ({ ...b, name: MARKUP }))
    }
  }

  it.effect("draws every view of a run whose every name is markup, as text", () =>
    Effect.gen(function*() {
      const against = { source: MARKUP, bundle: hostile() }
      const page = yield* open(reportOf({ against }, hostile()))
      check(page, "show-diff", true)
      check(page, "show-rtree", true)
      check(page, "show-labels", true)
      for (let i = 0; i < 3; i++) click(page, page.byId("next"))
      click(page, keyed(page, `pin:${MARKUP}nodes/n1`))
      click(page, Option.getOrThrow(Array.head(all(page.byId("swimlanes"), "[data-span=worker]"))))
      for (const id of ["scene", "frame-info", "problems", "slice", "lane-detail", "curves", "swimlanes", "ab-view"]) {
        expect([id, String.includes("<img")(page.byId(id).textContent ?? "")]).toEqual([id, true])
      }
      const elements = Array.fromIterable(page.window.document.querySelectorAll("body *"))
      expect(Array.filter(elements, (e) => String.toLowerCase(e.localName) === "img")).toHaveLength(0)
      const handlers = Array.flatMap(elements, (e) =>
        Array.filter(Array.map(Array.fromIterable(e.attributes), (a) => a.name), String.startsWith("on")))
      expect(handlers).toEqual([])
      expect(page.byId("slice").querySelector(".seed code")).toBeNull()
    }).pipe(Effect.scoped))

  it("is one script that makes no markup, with no character its own text would have to escape", () => {
    expect(SCRIPT).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document[.]write|eval[(]|new Function/)
    expect(SCRIPT).not.toMatch(/`|\$\{|\\/)
    expect(SCRIPT).not.toContain("</script")
  })
})
