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
import catalog from "../src/catalog.json" with { type: "json" }
import { at, prepareExample, widths } from "../src/draw.ts"
import { examples } from "../src/files.ts"
import { keys } from "../src/types.ts"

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
  // Step 14's character rows (catalog §B) draw what the character performs on; the rest are step 13's.
  const character = all.filter((e) => e.features.includes("character"))
  const rest = all.filter((e) => !e.features.includes("character"))
  const ofType = (key: string) => rest.filter((e) => e.types[0] === key)

  it("has the level-1 one-liner of each of the 33 types and the six flowchart and six sequence rows, each a catalog row", () => {
    for (const key of keys) expect(ofType(key).some((e) => e.level === 1), key).toBe(true)
    expect(ofType("flowchart").length).toBeGreaterThanOrEqual(6)
    expect(ofType("sequence").length).toBeGreaterThanOrEqual(6)
    const rows = new Set(catalog.map((r) => r.id))
    expect(all.filter((e) => !rows.has(e.id)).map((e) => e.id)).toEqual([])
  })

  it("has the six character rows step 14 draws, and not the two it leaves out", () => {
    expect(character.map((e) => e.id).sort()).toEqual([
      "character-draws-diagram",
      "character-morph-split-merge",
      "character-on-the-page",
      "character-points-at-part",
      "character-reduced-motion",
      "character-tour"
    ])
  })

  it("re-forms at 390 px: no example scrolls, or means to", () => {
    expect(all.filter((e) => e.problems?.includes("scrolls")).map((e) => e.id)).toEqual([])
  })

  it("draws only data committed under examples/data", () => {
    for (const e of all) {
      for (const d of e.data ?? []) expect(d.file, e.id).toMatch(/^[\w.-]+\.(json|csv|txt)$/)
    }
  })
})
