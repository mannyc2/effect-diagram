/**
 * Every tour, as r10 §12 tests it (step 14). Each tour decodes and the anchors it names are on its page's markup;
 * at each step's arrival the drawn body is within 2 px of its anchor, or touches the part it presses (measured on
 * the marks the overlay draws, against the page's targets); stills at fixed times are byte-identical across two
 * runs; and full and reduced playback leave each step with the character in the same place and end in the same
 * page state.
 */
import { beforeAll, describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Digest from "effect/crypto/Digest"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { castKey } from "../src/character/castKey.ts"
import * as Character from "../src/character/pages.ts"
import * as Performer from "../src/character/Performer.ts"
import { REST } from "../src/character/Rig.ts"
import type { Tour } from "../src/character/Script.ts"
import * as Shapes from "../src/character/Shapes.ts"
import { gap, type Stage } from "../src/character/Stage.ts"
import type { Check, State } from "../src/character/Verbs.ts"
import { load } from "./load.ts"
import { perform, type TourPage, tourPages } from "./tourPages.ts"

const pages = await load(tourPages)
const found = await load(Effect.forEach(pages, (p) => Character.castOf(p.facts), { concurrency: 1 }))
const keys = await load(Character.tourKeys)
const casts = new Map<string, Character.Cast>()
beforeAll(() => {
  for (const p of pages) {
    const cast = Option.getOrUndefined(found[pages.indexOf(p)]!)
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
  const m = Option.getOrUndefined(Array.findFirst(marks, (x) => x.id === c.mark))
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

/** How far drawn marks put the character from a state: its body, or each piece while it is split. */
const stray = (marks: ReadonlyArray<Shapes.Mark>, end: State): number => {
  const spots = end.pieces.length > 0 ? end.pieces : [{ id: "ch-body", x: end.x, y: end.y }]
  return Number.ReducerMax.combineAll(Array.map(spots, (s) => {
    const m = Option.getOrUndefined(Array.findFirst(marks, (x) => x.id === s.id))
    if (m === undefined) return Infinity
    const c = Shapes.centreOf(m)
    return Math.hypot(c.x - s.x, c.y - s.y)
  }))
}

/** The page as a tour leaves it: the parts still hidden (a block building with parts not yet shown). */
const hidden = (touches: ReadonlyArray<{ readonly anchor: string; readonly cls: string }>): ReadonlyArray<string> => {
  const building = new Set(Array.map(Array.filter(touches, (t) => t.cls === "ch-building"), (t) => t.anchor))
  const shown = new Set(Array.map(Array.filter(touches, (t) => t.cls === "ch-shown"), (t) => t.anchor))
  return Array.filter(
    [...shown, ...building],
    (a) => !shown.has(a) && building.has(String.split(a, "#")[0]) && String.includes(a, "#")
  )
}

const stills = (p: TourPage, tour: Tour): string => {
  const { perf, stages } = perform(p.facts, castFor(p), tour)
  const out: Array<string> = []
  for (let t = 0; t <= perf.duration; t += 250) {
    const stage = stages[Option.getOrElse(Array.findLastIndex(perf.steps, (s) => s.start <= t), () => -1)] ?? stages[0]!
    out.push(Shapes.stillSvg(Performer.marksAt(perf, t), "ink", stage.width, stage.height))
  }
  return Array.join(out, "\n")
}

const utf8 = new TextEncoder()

it("each tour file is named for its page's path, the name the character's chunk fetches the cast by", () => {
  expect(Array.map(pages, (p) => castKey(p.facts.path))).toEqual(keys)
})

describe.each(Array.map(pages, (p) => [p.facts.key, p] as const))("the tours of %s", (_, p) => {
  it("decode, and name only anchors its markup has", () => {
    const cast = castFor(p)
    expect(cast.tours.length).toBeGreaterThanOrEqual(1)
    expect(Character.missing(p.html, cast)).toEqual([])
  })

  it("arrive within 2 px of each anchor at each step's arrival, on the drawn marks", () => {
    for (const tour of castFor(p).tours) {
      const { perf, stages } = perform(p.facts, castFor(p), tour)
      Array.forEach(perf.steps, (s, i) => {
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

  layer(Digest.layerWebCrypto)((it) => {
    it.effect("draw byte-identical stills at fixed times on two runs", () =>
      Effect.gen(function*() {
        const digest = yield* Digest.Digest
        const hash = (text: string) =>
          Effect.map(digest.digestHex(Digest.sha256, utf8.encode(text)), (hex) => String.slice(hex, 0, 16))
        for (const tour of castFor(p).tours) {
          const first = yield* hash(stills(p, tour))
          expect(yield* hash(stills(p, tour)), tour.id).toBe(first)
        }
      }))
  })

  it("end in the same page state and place in full and reduced motion", () => {
    for (const tour of castFor(p).tours) {
      const { perf } = perform(p.facts, castFor(p), tour)
      // Each step leaves the character where its end state says, the state the next step starts from in either
      // form: the reduced form's marks at the step's last moment within 2 px of it (the full form's arrival is the
      // test above). The rest after the last step draws the end state in both forms, so the tour's end alone
      // would not show a reduced form that lands elsewhere.
      Array.forEach(perf.steps, (s, i) => {
        const last = s.start + (s.cut ?? s.played.duration) - 0.5
        expect(stray(Performer.marksAt(perf, last, true), s.played.end), `${tour.id} step ${i} (${s.step._tag})`)
          .toBeLessThanOrEqual(2)
      })
      const end = perf.duration + 1
      const [a, b] = [Performer.touchesAt(perf, end, false), Performer.touchesAt(perf, end, true)]
      expect(hidden(a), tour.id).toEqual([])
      expect(hidden(b), tour.id).toEqual([])
      const pressed = (ts: typeof a) =>
        Array.sort(
          [
            ...new Set(
              Array.map(Array.filter(ts, (t) => t.cls !== "ch-shown" && t.cls !== "ch-building"), (t) => t.anchor)
            )
          ],
          String.Order
        )
      expect(pressed(b), tour.id).toEqual(pressed(a))
    }
  })
})
