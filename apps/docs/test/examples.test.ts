/**
 * Every example is a test. It reads; reading, checking and drawing raise exactly the problems it declares (errors
 * and warnings: a note such as `form-changed` is the narrow form at work); and its drawing at 390 and 1440 px
 * matches its snapshot. A snapshot is `Testing.snapshot`'s text of the scene, which holds every colour token in
 * light and in dark, so one file per width covers both schemes; each scheme's SVG is written as well, and must
 * paint with that scheme's canvas and carry no script.
 */
import * as Svg from "effect-diagram/Svg"
import * as Testing from "effect-diagram/testing"
import { describe, expect, it } from "vitest"
import { areas } from "../src/areas.ts"
import catalog from "../src/catalog.json" with { type: "json" }
import { at, prepareExample, widths } from "../src/draw.ts"
import { examples } from "../src/files.ts"
import { keys, names } from "../src/types.ts"

const all = await examples()

describe.each(all.map((e) => [e.id, e] as const))("%s", (_, e) => {
  const prepared = prepareExample(e)
  const drawn = widths.map((width) => ({ width, drawn: at(prepared, width) }))

  it("raises exactly the problems it declares", () => {
    const raised = [...prepared.found, ...drawn.flatMap((d) => d.drawn.problems)].filter((p) => p.severity !== "info")
    expect([...new Set(raised.map((p) => p.code))].sort()).toEqual([...new Set(e.problems ?? [])].sort())
  })

  it.each(widths)("at %i px, in light and dark, matches its snapshot", async (width) => {
    const scene = drawn.find((d) => d.width === width)?.drawn.scene
    if (scene === undefined) throw new Error(`no drawing at ${width}`)
    await expect(Testing.snapshot(scene)).toMatchFileSnapshot(`snapshots/${e.id}.${width}.txt`)
    const canvas = scene.palette["canvas"]
    for (const scheme of ["light", "dark"] as const) {
      const svg = Svg.write(scene, { scheme })
      expect(svg).not.toMatch(/<script/i)
      if (canvas !== undefined) expect(svg).toContain(scheme === "light" ? canvas.light : canvas.dark ?? canvas.light)
    }
  })
})

describe("the set", () => {
  const ofType = (key: string) => all.filter((e) => e.types[0] === key)

  it("has the level-1 one-liner of each of the 33 types and the six flowchart and six sequence rows, each a catalog row", () => {
    for (const key of keys) expect(ofType(key).some((e) => e.level === 1), key).toBe(true)
    expect(ofType("flowchart").length).toBeGreaterThanOrEqual(6)
    expect(ofType("sequence").length).toBeGreaterThanOrEqual(6)
    const rows = new Set(catalog.map((r) => r.id))
    expect(all.filter((e) => !rows.has(e.id)).map((e) => e.id)).toEqual([])
  })

  it("re-forms at 390 px: no example scrolls, or means to", () => {
    expect(all.filter((e) => e.problems?.includes("scrolls")).map((e) => e.id)).toEqual([])
  })

  it("names each example with a plain slug, which the playground fetches its text by (islands/playExample.ts)", () => {
    expect(all.map((e) => e.id).filter((id) => !/^[a-z0-9][a-z0-9-]*$/.test(id))).toEqual([])
  })

  it("features in each area one of its examples of a type, as the catalog groups them (areas.ts)", () => {
    const groups = new Map(catalog.map((r) => [r.id, r.group]))
    for (const area of areas) {
      const featured = all.find((e) => e.id === area.featured)
      expect(area.types, area.slug).toContain(featured?.types[0])
      expect([...Object.values(names), "Custom types"], area.slug).toContain(groups.get(area.featured))
    }
  })

  it("draws only data committed under examples/data", () => {
    for (const e of all) {
      for (const d of e.data ?? []) expect(d.file, e.id).toMatch(/^[\w.-]+\.(json|csv|txt)$/)
    }
  })
})
