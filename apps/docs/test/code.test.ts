/**
 * The code an example shows (`examples/code`) runs here, and does what the example's story says: each example with
 * code has its check below, and the sheet shows that file whole.
 */
import * as Diagram from "effect-diagram/Diagram"
import { describe, expect, it } from "vitest"
import { RouteNetwork } from "../examples/code/custom-route-strip.ts"
import { alsoAs, at, prepareExample } from "../src/draw.ts"
import type { Example } from "../src/Example.ts"
import { examples, read } from "../src/files.ts"

const all = await examples()
const byId = (id: string): Example => {
  const e = all.find((x) => x.id === id)
  if (e === undefined) throw new Error(`no example ${id}`)
  return e
}

const checks: Readonly<Record<string, () => void | Promise<void>>> = {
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
