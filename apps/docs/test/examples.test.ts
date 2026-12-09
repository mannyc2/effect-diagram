/**
 * Every example is a test. It reads; reading, checking and drawing raise exactly the problems it declares (errors
 * and warnings: a note such as `form-changed` is the narrow form at work); and its drawing at 390 and 1440 px
 * matches its snapshot. A snapshot is `Testing.snapshot`'s text of the scene, which holds every colour token in
 * light and in dark, so one file per width covers both schemes; each scheme's SVG is written as well, and must
 * paint with that scheme's canvas and carry no script.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Svg from "effect-diagram/Svg"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { areas } from "../src/areas.ts"
import catalog from "../src/catalog.json" with { type: "json" }
import { at, prepareExample, widths } from "../src/draw.ts"
import { examples } from "../src/files.ts"
import { keys, names } from "../src/types.ts"
import { load } from "./load.ts"

const all = await load(examples)

describe.each(Array.map(all, (e) => [e.id, e] as const))("%s", (_, e) => {
  const prepared = prepareExample(e)
  const drawn = Array.map(widths, (width) => ({ width, drawn: at(prepared, width) }))

  it("raises exactly the problems it declares", () => {
    const raised = Array.filter(
      [...prepared.found, ...Array.flatMap(drawn, (d) => d.drawn.problems)],
      (p) => p.severity !== "info"
    )
    expect(Array.sort([...new Set(Array.map(raised, (p) => p.code))], String.Order))
      .toEqual(Array.sort([...new Set(e.problems ?? [])], String.Order))
  })

  it.effect.each(widths)("at %i px, in light and dark, matches its snapshot", (width) =>
    Effect.gen(function*() {
      const scene = Option.getOrUndefined(Array.findFirst(drawn, (d) => d.width === width))?.drawn.scene
      if (scene === undefined) throw new Error(`no drawing at ${width}`)
      yield* Effect.promise(() => expect(Testing.snapshot(scene)).toMatchFileSnapshot(`snapshots/${e.id}.${width}.txt`))
      const canvas = scene.palette["canvas"]
      for (const scheme of ["light", "dark"] as const) {
        const svg = Svg.write(scene, { scheme })
        expect(svg).not.toMatch(/<script/i)
        if (canvas !== undefined) expect(svg).toContain(scheme === "light" ? canvas.light : canvas.dark ?? canvas.light)
      }
    }))
})

describe("the set", () => {
  const ofType = (key: string) => Array.filter(all, (e) => e.types[0] === key)

  it("has the level-1 one-liner of each of the 33 types and the six flowchart and six sequence rows, each a catalog row", () => {
    for (const key of keys) expect(Array.some(ofType(key), (e) => e.level === 1), key).toBe(true)
    expect(ofType("flowchart").length).toBeGreaterThanOrEqual(6)
    expect(ofType("sequence").length).toBeGreaterThanOrEqual(6)
    const rows = new Set(Array.map(catalog, (r) => r.id))
    expect(Array.map(Array.filter(all, (e) => !rows.has(e.id)), (e) => e.id)).toEqual([])
  })

  it("re-forms at 390 px: no example scrolls, or means to", () => {
    expect(Array.map(Array.filter(all, (e) => Array.contains(e.problems ?? [], "scrolls")), (e) => e.id)).toEqual([])
  })

  it("names each example with a plain slug, which the playground fetches its text by (islands/playExample.ts)", () => {
    expect(Array.filter(Array.map(all, (e) => e.id), (id) => !/^[a-z0-9][a-z0-9-]*$/.test(id))).toEqual([])
  })

  it("features in each area one of its examples of a type, as the catalog groups them (areas.ts)", () => {
    const groups = new Map(Array.map(catalog, (r) => [r.id, r.group] as const))
    for (const area of areas) {
      const featured = Option.getOrUndefined(Array.findFirst(all, (e) => e.id === area.featured))
      expect(area.types, area.slug).toContain(featured?.types[0])
      expect([...Record.values(names), "Custom types"], area.slug).toContain(groups.get(area.featured))
    }
  })

  it("draws only data committed under examples/data", () => {
    for (const e of all) {
      for (const d of e.data ?? []) expect(d.file, e.id).toMatch(/^[\w.-]+\.(json|csv|txt)$/)
    }
  })
})
