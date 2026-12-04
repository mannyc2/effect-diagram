/**
 * The code an example shows (`examples/code`) runs here, and does what the example's story says: each example with
 * code has its check below, and the sheet shows that file whole.
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Effect from "effect/Effect"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { RouteNetwork } from "../examples/code/custom-route-strip.ts"
import * as kanbanDrag from "../examples/code/drag-kanban-cards.ts"
import * as roundtrip from "../examples/code/format-mermaid-roundtrip.ts"
import * as lightDark from "../examples/code/look-light-dark-system.ts"
import * as uswds from "../examples/code/look-uswds-tokens.ts"
import * as agentFix from "../examples/code/mcp-agent-fix.ts"
import * as morph from "../examples/code/morph-bars-pie-donut.ts"
import * as edit from "../examples/code/motion-edit-plays.ts"
import * as reduced from "../examples/code/motion-reduced.ts"
import * as pngCli from "../examples/code/png-cli-draw.ts"
import * as room from "../examples/code/room-phone-desktop.ts"
import { alsoAs, at, prepareExample } from "../src/draw.ts"
import type { Example } from "../src/Example.ts"
import { data, examples, read } from "../src/files.ts"

const all = await examples()
const byId = (id: string): Example => {
  const e = all.find((x) => x.id === id)
  if (e === undefined) throw new Error(`no example ${id}`)
  return e
}

/** Runs `f` in a folder of its own, removed after by the exact path it was made at. */
const inFolder = <A>(f: (dir: string) => A): A => {
  const dir = mkdtempSync(join(tmpdir(), "docs-example-"))
  try {
    return f(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A recorded session's turns, as examples/data holds them. */
const recorded = (file: string): unknown => JSON.parse(data(file).text).turns

const checks: Readonly<Record<string, () => void | Promise<void>>> = {
  "look-light-dark-system": () => {
    // One scene written three ways: the same marks in the same places, only the colours differ.
    expect(lightDark.marks(lightDark.svg.dark)).toBe(lightDark.marks(lightDark.svg.light))
    expect(lightDark.marks(lightDark.svg.auto)).toBe(lightDark.marks(lightDark.svg.light))
    expect(lightDark.svg.dark).not.toBe(lightDark.svg.light)
    expect(lightDark.svg.auto).toContain("prefers-color-scheme:dark")
  },
  "motion-edit-plays": () => {
    const { came, went, moved } = edit.changes(edit.from, edit.to)
    expect(went).toEqual(["edges/vary->asked", "nodes/asked", "edges/asked->validate", "edges/asked->nocache"])
    expect(came).toEqual(["edges/vary->nocache"])
    expect(moved).toContain("nodes/fresh")
    // Halfway, what went is half faded; the transition starts and ends on the two drawings exactly.
    const half = edit.transition.at(edit.transition.duration / 2).marks.filter((m) => m.part === "nodes/asked")
    expect(half.length).toBeGreaterThan(0)
    for (const m of half) expect(m.paint?.opacity).toBeCloseTo(0.5)
    expect(edit.transition.at(0)).toEqual(edit.from)
    expect(edit.transition.at(edit.transition.duration)).toEqual(edit.to)
  },
  "motion-reduced": () => {
    // Both plans end on the same scene and take as long; halfway, only the staged one has marks between their ends.
    const { reduced: less, staged } = reduced
    expect(less.duration).toBe(staged.duration)
    expect(less.at(less.duration)).toEqual(staged.at(staged.duration))
    const [from, to] = [reduced.placed(staged.from), reduced.placed(staged.to)]
    const between = (t: typeof staged) =>
      [...reduced.placed(t.at(t.duration / 2))].filter(([id, at]) => at !== from.get(id) && at !== to.get(id))
    expect(between(staged).length).toBeGreaterThan(0)
    expect(between(less)).toEqual([])
  },
  "room-phone-desktop": () => {
    // Two forms between 320 and 1440 px: the narrow one on a phone, wide at 1200; neither sets text under 12 px.
    expect(room.forms.map((f) => f.form)).toEqual(["rail", "wide"])
    expect([room.formAt(390), room.formAt(1200)]).toEqual(["rail", "wide"])
    for (const f of room.forms) expect(f.smallestText).toBeGreaterThanOrEqual(12)
  },
  "look-uswds-tokens": () => {
    // Every pair the look promises passes, and six types draw in it with no problem but the narrow form's notes.
    expect(uswds.audit).toEqual([])
    expect(uswds.six.map((d) => d.type)).toEqual(["flowchart", "xychart", "gantt", "sequence", "pie", "er"])
    for (const d of uswds.six) expect(d.problems.filter((p) => p.severity !== "info"), d.id).toEqual([])
    // The sheet draws in it: the example's scene paints with the USWDS tokens, light and dark.
    const scene = at(prepareExample(byId("look-uswds-tokens")), 1440).scene
    expect(scene.palette["text"]).toEqual({ light: "#1b1b1b", dark: "#f0f0f0" })
    expect(scene.palette["border"]).toEqual({ light: "#71767a", dark: "#a9aeb1" })
  },
  "mcp-agent-fix": async () => {
    // The session replayed answers what was recorded, turn by turn: drift fails here.
    expect(await Effect.runPromise(agentFix.session)).toEqual(recorded("mcp-agent-fix.session.json"))
  },
  "morph-bars-pie-donut": () => {
    // Every bar pairs with its own slice, by the folder they share as their key, and the morph runs between them.
    for (const pair of morph.pairs(morph.scenes.bars, morph.scenes.pie)) {
      expect(pair.from, pair.folder).toBeDefined()
      expect(pair.to, pair.folder).toBe(`slices/${pair.folder}`)
    }
    expect(morph.toPie.at(0)).toBe(morph.toPie.from)
    expect(morph.toPie.at(morph.toPie.duration)).toBe(morph.toPie.to)
    expect(morph.toDonut.at(morph.toDonut.duration)).toBe(morph.scenes.donut)
  },
  "drag-kanban-cards": async () => {
    // The card goes into Merged, and the page was asked once to keep it.
    const merged = await Effect.runPromise(kanbanDrag.mergeLane("ex-features"))
    expect(merged).toEqual({
      asked: [{ by: "user", patch: [{ op: "replace", path: "/cards/lane_ex_features/column", value: "merged" }] }],
      column: "merged",
      version: 1
    })
  },
  "format-mermaid-roundtrip": () => {
    // Reading and writing back give the text unchanged; the rename changes one line.
    expect(roundtrip.changed(byId("format-mermaid-roundtrip").text, roundtrip.after)).toEqual([
      { before: "  FINWAIT_2 : FINWAIT-2", after: "  FINWAIT_2 : FIN-WAIT-2" }
    ])
    expect(roundtrip.model.states).toHaveLength(11)
    expect(roundtrip.model.transitions).toHaveLength(20)
  },
  "png-cli-draw": () =>
    inFolder((dir) => {
      const run = pngCli.draw(dir, 390)
      expect(run.status, run.stderr).toBe(0)
      expect([...run.png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
      const [width] = pngCli.sizeOf(run.png)
      // At 390 px of room, the PNG is no wider than the room (at the bin's pixel ratio).
      expect(width).toBeGreaterThan(0)
      expect(width / 2).toBeLessThanOrEqual(390)
    }),
  "custom-route-strip": () => {
    const e = byId("custom-route-strip")
    const p = prepareExample(e)
    const model = p.checked as { stops: ReadonlyArray<{ id: string }>; hops: ReadonlyArray<unknown> }
    // Across a wide screen every stop sits on one line; down a phone, one under another.
    const stopsAt = (width: number) => at(p, width).scene.marks.filter((m) => m._tag === "Ellipse")
    const ys = new Set(stopsAt(1440).map((m) => (m._tag === "Ellipse" ? m.cy : 0)))
    const xs = new Set(stopsAt(390).map((m) => (m._tag === "Ellipse" ? m.cx : 0)))
    expect([ys.size, xs.size]).toEqual([1, 1])
    expect(stopsAt(390)).toHaveLength(model.stops.length)
    // Diagram.network draws the same model from the Schema alone: a box for each stop, a line for each hop.
    const network = at(alsoAs(p, RouteNetwork), 1440).scene
    for (const s of model.stops) expect(network.marks.some((m) => m.part === `stops/${s.id}`), s.id).toBe(true)
    expect(new Set(network.marks.filter((m) => m.part?.startsWith("hops/")).map((m) => m.part)).size)
      .toBe(model.hops.length)
    // The checks come from the two marks: a hop to a stop that isn't there is a dangling-ref, with a fix.
    const broken = { ...model, hops: [...model.hops, { from: "MLBR", to: "SFOO" }] }
    const [problem] = Diagram.problems(RouteNetwork)(broken)
    expect(problem).toMatchObject({ code: "dangling-ref", at: "/hops/MLBR->SFOO/to" })
    expect(problem?.fix?.length).toBeGreaterThan(0)
  }
}

describe("every example's code", () => {
  const withCode = all.filter((e) => e.code !== undefined)

  it("has its check here", () => {
    expect(withCode.map((e) => e.id).filter((id) => !(id in checks))).toEqual([])
  })

  it("is shown whole: the sheet's text is the file", () => {
    for (const e of withCode) expect(e.code?.text, e.id).toBe(read(`examples/code/${e.code?.file}`))
  })
})

describe.each(Object.entries(checks))("%s", (_, check) => {
  it("does what its story says", check)
})
