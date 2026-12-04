/**
 * Every tour, as r10 §12 tests it (step 14). Each tour decodes and the anchors it names are on its page's markup;
 * at each step's arrival the drawn body is within 2 px of its anchor, or touches the part it presses (measured on
 * the marks the overlay draws, against the page's targets); stills at fixed times are byte-identical across two
 * runs; and full and reduced playback end in the same page state with the character in the same place.
 */
import { createHash } from "node:crypto"
import { beforeAll, describe, expect, it } from "vitest"
import * as Character from "../src/character/pages.ts"
import * as Performer from "../src/character/Performer.ts"
import { REST } from "../src/character/Rig.ts"
import type { Tour } from "../src/character/Script.ts"
import * as Shapes from "../src/character/Shapes.ts"
import { gap, type Stage } from "../src/character/Stage.ts"
import type { Check } from "../src/character/Verbs.ts"
import { perform, type TourPage, tourPages } from "./tourPages.ts"

const pages = await tourPages()
const casts = new Map<string, Character.Cast>()
beforeAll(() => {
  for (const p of pages) {
    const cast = Character.castOf(p.facts)
    if (cast !== undefined) casts.set(p.facts.key, cast)
  }
})
const castFor = (p: TourPage): Character.Cast => {
  const cast = casts.get(p.facts.key)
  if (cast === undefined) throw new Error(`${p.facts.key}: no cast`)
  return cast
}

/** How far a check's mark is from where it must be, in px, on the drawn marks. */
const miss = (c: Check, marks: ReadonlyArray<Shapes.Mark>, stage: Stage): number => {
  const m = marks.find((x) => x.id === c.mark)
  if (m === undefined) return Infinity
  const pts = Shapes.drawnPoints(m)
  const target = c.anchor === "" ? undefined : stage.target(c.anchor)
  switch (c.mode) {
    case "centre": {
      const p = Shapes.centreOf(m)
      return Math.hypot(p.x - c.point.x, p.y - c.point.y)
    }
    case "touch": {
      if (target === undefined) return Infinity
      let best = Infinity
      for (let i = 0; i + 1 < pts.length; i += 2) best = Math.min(best, gap(target, { x: pts[i]!, y: pts[i + 1]! }))
      return best
    }
    case "tip": {
      let best = Infinity
      for (let i = 0; i + 1 < pts.length; i += 2) {
        best = Math.min(best, Math.hypot(pts[i]! - c.point.x, pts[i + 1]! - c.point.y))
      }
      return best
    }
  }
}

/** Where a check's point must sit for its anchor: on the target's box for a tip, beside it for a body. */
const offAnchor = (c: Check, stage: Stage): number => {
  if (c.anchor === "" || c.mode === "touch") return 0
  const target = stage.target(c.anchor)
  if (target === undefined) return Infinity
  return Math.max(0, gap(target, c.point) - (c.mode === "tip" ? 0 : REST.radius + 0.5))
}

/** The page as a tour leaves it: the parts still hidden (a block building with parts not yet shown). */
const hidden = (touches: ReadonlyArray<{ readonly anchor: string; readonly cls: string }>): ReadonlyArray<string> => {
  const building = new Set(touches.filter((t) => t.cls === "ch-building").map((t) => t.anchor))
  const shown = new Set(touches.filter((t) => t.cls === "ch-shown").map((t) => t.anchor))
  return [...shown, ...building].filter((a) => !shown.has(a) && building.has(a.split("#")[0]!) && a.includes("#"))
}

const stills = (p: TourPage, tour: Tour): string => {
  const { perf, stages } = perform(p.facts, castFor(p), tour)
  const out: Array<string> = []
  for (let t = 0; t <= perf.duration; t += 250) {
    const stage = stages[perf.steps.findLastIndex((s) => s.start <= t)] ?? stages[0]!
    out.push(Shapes.stillSvg(Performer.marksAt(perf, t), "ink", stage.width, stage.height))
  }
  return out.join("\n")
}

describe.each(pages.map((p) => [p.facts.key, p] as const))("the tours of %s", (_, p) => {
  it("decode, and name only anchors its markup has", () => {
    const cast = castFor(p)
    expect(cast.tours.length).toBeGreaterThanOrEqual(1)
    expect(Character.missing(p.html, cast)).toEqual([])
  })

  it("arrive within 2 px of each anchor at each step's arrival, on the drawn marks", () => {
    for (const tour of castFor(p).tours) {
      const { perf, stages } = perform(p.facts, castFor(p), tour)
      perf.steps.forEach((s, i) => {
        const stage = stages[i]!
        for (const c of s.played.checks) {
          const at = s.start + s.played.arrive
          expect(
            miss(c, Performer.marksAt(perf, at), stage),
            `${tour.id} step ${i} (${s.step._tag} ${c.anchor}) at ${at} ms`
          )
            .toBeLessThanOrEqual(2)
          expect(offAnchor(c, stage), `${tour.id} step ${i}: its point is away from ${c.anchor}`).toBeLessThanOrEqual(2)
        }
      })
    }
  })

  it("draw byte-identical stills at fixed times on two runs", () => {
    const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16)
    for (const tour of castFor(p).tours) expect(hash(stills(p, tour)), tour.id).toBe(hash(stills(p, tour)))
  })

  it("end in the same page state and place in full and reduced motion", () => {
    for (const tour of castFor(p).tours) {
      const { perf } = perform(p.facts, castFor(p), tour)
      const end = perf.duration + 1
      const body = (reduced: boolean) => {
        const m = Performer.marksAt(perf, end, reduced).find((x) => x.id === "ch-body")
        return m === undefined ? undefined : Shapes.centreOf(m)
      }
      const [full, reduced] = [body(false), body(true)]
      expect(full, tour.id).toBeDefined()
      expect(Math.hypot(full!.x - reduced!.x, full!.y - reduced!.y), tour.id).toBeLessThanOrEqual(0.5)
      const [a, b] = [Performer.touchesAt(perf, end, false), Performer.touchesAt(perf, end, true)]
      expect(hidden(a), tour.id).toEqual([])
      expect(hidden(b), tour.id).toEqual([])
      const pressed = (ts: typeof a) =>
        [...new Set(ts.filter((t) => t.cls !== "ch-shown" && t.cls !== "ch-building").map((t) => t.anchor))].sort()
      expect(pressed(b), tour.id).toEqual(pressed(a))
    }
  })
})
