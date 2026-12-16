/**
 * Every tour, as r10 §12 tests it (step 14), planned chapter by chapter as the browser plays it (test/tourPages.ts).
 * Each tour decodes and the anchors it names are on its page's markup; at each fact's own moment (the one its time
 * names: a press's contact, a grip, a release, a hop's touchdown, a point's reach, a morph, a split, a build's start;
 * else its move's end) the drawn body is within 2 px of where the fact puts it, or touches the part it presses or
 * grips, or holds the part it carries where the live board drops it (measured on the marks the overlay draws, against
 * the page's parts); stills at fixed times are byte-identical across two runs; and full and
 * reduced motion end each move with the character drawn in the same place, and end in the same page state.
 */
import { describe, expect, it, layer } from "@effect/vitest"
import type * as Page from "effect-diagram/Page"
import * as Scene from "effect-diagram/Scene"
import type * as Script from "effect-diagram/Script"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Digest from "effect/crypto/Digest"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { Cast as CastSchema } from "../src/character/Cast.ts"
import { castKey } from "../src/character/castKey.ts"
import { align } from "../src/character/Character.ts"
import * as Geo from "../src/character/Geometry.ts"
import * as Character from "../src/character/pages.ts"
import type { Tour } from "../src/character/Script.ts"
import * as Shapes from "../src/character/Shapes.ts"
import { type Fact, standOf, type State } from "../src/character/State.ts"
import * as Tours from "../src/character/Tour.ts"
import { load } from "./load.ts"
import { type Chapter, perform, type TourPage, tourPages } from "./tourPages.ts"

const pages = await load(tourPages)
const found = await load(Effect.forEach(pages, (p) => Character.castOf(p.facts), { concurrency: 1 }))
const keys = await load(Character.tourKeys)
const castFor = (p: TourPage): Character.Cast =>
  Option.getOrThrowWith(found[pages.indexOf(p)] ?? Option.none(), () => new Error(`${p.facts.key}: no cast`))

/** Where a fact leaves the character at its own moment: a mark's centre on a point, the arrow's tip, or a touch. */
type Check =
  | { readonly mode: "centre"; readonly mark: string; readonly point: Page.Point; readonly part?: string }
  | { readonly mode: "tip"; readonly point: Page.Point; readonly part: string }
  | { readonly mode: "touch"; readonly part: string }

const shapeOf = (snapshot: Page.Snapshot, part: string): Page.Shape =>
  Option.getOrThrowWith(HashMap.get(snapshot.parts, part), () => new Error(`no part ${part}`))

const checksOf = (fact: Fact, after: State, snapshot: Page.Snapshot): ReadonlyArray<Check> => {
  const shape = (part: string) => shapeOf(snapshot, part)
  const centre = (part: string, point: Page.Point, mark = "ch-body"): Check => ({ mode: "centre", mark, point, part })
  switch (fact._tag) {
    case "Arrived":
      return [fact.by === "hop" ? { mode: "touch", part: fact.on } : centre(fact.on, Geo.seat(shape(fact.on).box))]
    case "Pressed":
    case "Held":
      return [{ mode: "touch", part: fact.part }]
    case "Dropped": {
      const lands = Geo.dropKey(fact.part, fact.into ?? "")
      return [centre(lands, Geo.seat(shape(lands).box))]
    }
    case "Hovered":
      return [{ mode: "tip", point: Geo.nearest(shape(fact.part).box, standOf(after)), part: fact.part }]
    case "Traced":
      return [centre(fact.part, Scene.pointAt(Geo.outlineOf(shape(fact.part)), { share: 1 }).point)]
    case "Became":
      return [centre(fact.part, Geo.outlineCentre(Geo.outlineOf(shape(fact.part))))]
    case "Split":
      return Array.map(fact.parts, (p, i) => centre(p, Geo.outlineCentre(Geo.outlineOf(shape(p))), `ch-piece-${i}`))
    case "Merged":
      return [{ mode: "centre", mark: "ch-body", point: after.at }]
    case "Drew":
      return Array.map(Array.take(fact.parts, 1), (p) => centre(p, Geo.seat(shape(p).box)))
    default:
      return []
  }
}

const pointsOf = (m: Shapes.Mark): ReadonlyArray<Page.Point> =>
  Array.map(Array.chunksOf(Shapes.drawnPoints(m), 2), ([x, y]) => ({ x, y: y ?? 0 }))

/** How far a check's mark is from where it must be, in px, on the drawn marks. */
const miss = (c: Check, marks: ReadonlyArray<Shapes.Mark>, snapshot: Page.Snapshot): number =>
  Option.match(Array.findFirst(marks, (m) => m.id === (c.mode === "centre" ? c.mark : "ch-body")), {
    onNone: () => Infinity,
    onSome: (m) =>
      c.mode === "centre"
        ? Geo.dist(Shapes.centreOf(m), c.point)
        : Number.ReducerMin.combineAll(Array.map(pointsOf(m), (p) =>
          c.mode === "tip" ? Geo.dist(p, c.point) : Geo.gap(shapeOf(snapshot, c.part).box, p)))
  })

/** Where a check's point must sit for its part: on the part's box for a tip, beside it for a body. */
const offAnchor = (c: Check, snapshot: Page.Snapshot): number =>
  c.mode === "touch" || c.part === undefined
    ? 0
    : Math.max(0, Geo.gap(shapeOf(snapshot, c.part).box, c.point) - (c.mode === "tip" ? 0 : Geo.R + 0.5))

/** The own moment of each fact of a chapter: the one its time names, else its move's last. */
const ownMoment = (chapter: Chapter, j: number): Option.Option<Script.Moment> => {
  const mine = Array.filter(chapter.line.moments, (m) => m.fact === j)
  const named = Option.flatMap(
    Option.flatMap(Option.fromNullishOr(chapter.facts[j]), align),
    (name) => Array.findFirst(mine, (m) => m.name === name)
  )
  return Option.orElse(named, () => Array.last(mine))
}

/** When each fact's move ends: its last key's time. */
const endOf = (chapter: Chapter, j: number): number =>
  Option.match(Array.findLast(chapter.line.keys, (k) => k.fact === j), {
    onNone: () => 0,
    onSome: (k) => Duration.toMillis(k.time)
  })

const marksAt = (chapter: Chapter, t: number) => Effect.map(chapter.line.at(t), Shapes.marksOf)

/** How far drawn marks put the character from where other marks have it: its body, or each piece while it is split. */
const stray = (got: ReadonlyArray<Shapes.Mark>, want: ReadonlyArray<Shapes.Mark>): number =>
  Number.ReducerMax.combineAll(Array.flatMap(want, (w) =>
    w.id !== "ch-body" && !String.startsWith(w.id, "ch-piece")
      ? []
      : [Option.match(Array.findFirst(got, (g) => g.id === w.id), {
        onNone: () => Infinity,
        onSome: (g) => Geo.dist(Shapes.centreOf(g), Shapes.centreOf(w))
      })]))

/** The page as a tour leaves it: what it touched, each chapter's touches in order. */
const touched = (chapters: ReadonlyArray<Chapter>, reduced: boolean): ReadonlyArray<Tours.Touch> =>
  Array.flatMap(chapters, (c) => Array.map(Tours.touches(c.line, c.facts, reduced), (t) => t.touch))

/** The parts still hidden: a block building with parts not yet shown. */
const hidden = (touches: ReadonlyArray<Tours.Touch>): ReadonlyArray<string> => {
  const building = new Set(Array.map(Array.filter(touches, (t) => t.cls === "ch-building"), (t) => t.anchor))
  const shown = new Set(Array.map(Array.filter(touches, (t) => t.cls === "ch-shown"), (t) => t.anchor))
  return Array.filter(
    [...shown, ...building],
    (a) => !shown.has(a) && building.has(String.split(a, "#")[0]) && String.includes(a, "#")
  )
}

/** The parts pressed or pulsed, each once. */
const pressed = (touches: ReadonlyArray<Tours.Touch>): ReadonlyArray<string> =>
  Array.sort(
    [
      ...new Set(
        Array.map(Array.filter(touches, (t) => t.cls !== "ch-shown" && t.cls !== "ch-building"), (t) => t.anchor)
      )
    ],
    String.Order
  )

const stills = (p: TourPage, tour: Tour) =>
  Effect.gen(function*() {
    const { chapters } = yield* perform(p, castFor(p), tour)
    const out: Array<string> = []
    for (const c of chapters) {
      for (let t = 0; t <= Duration.toMillis(c.line.duration); t += 250) {
        out.push(Shapes.stillSvg(yield* marksAt(c, t), "ink", c.page.width, c.page.height))
      }
    }
    return Array.join(out, "\n")
  })

const utf8 = new TextEncoder()

it("each tour file is named for its page's path, the name the character's chunk fetches the cast by", () => {
  expect(Array.map(pages, (p) => castKey(p.facts.path))).toEqual(keys)
})

it.effect("a tour file the build cannot cast fails as CastFailed, naming the file and why", () =>
  Effect.gen(function*() {
    const render = Character.renderBlocks({})
    const why = (facts: Character.Facts, file: unknown) =>
      Effect.map(Effect.flip(Character.cast(facts, file, render)), (e) => [e._tag, e.message] as const)
    const [tag, undecoded] = yield* why(Character.playFacts, { tours: [] })
    expect(tag).toBe("CastFailed")
    expect(undecoded).toMatch(/^tours\/play\.json: /)
    expect((yield* why(Character.playFacts, { tours: [{}], edits: { e: {} } }))[1]).toBe(
      "tours/play.json: edit e on a page with no document"
    )
    const documented = Option.getOrThrow(Array.findFirst(pages, (p) => p.facts.doc !== undefined)).facts
    expect((yield* why(documented, { tours: [{}], edits: { e: { words: "", ops: [] } } }))[1]).toMatch(
      /: edit e breaks the policy: /
    )
    expect((yield* why(Character.playFacts, { tours: [{ nonsense: true }] }))[1]).toMatch(
      /^tours\/play\.json \/tours\/0/
    )
  }))

const decode = /*#__PURE__*/ Schema.decodeUnknownResult(CastSchema)

it("every cast decodes as the chunk decodes it from its JSON; a payload of another shape does not", () => {
  for (const c of Array.getSomes(found)) {
    const json: unknown = JSON.parse(JSON.stringify(c))
    expect(decode(json), c.path).toEqual(Result.succeed(json))
  }
  const [first] = Array.getSomes(found)
  expect(Result.isFailure(decode({ ...first, tours: "none" }))).toBe(true)
  expect(Result.isFailure(decode({ ...first, edits: { e: { words: "x", ops: [], html: { b: 1 } } } }))).toBe(true)
  expect(Result.isFailure(decode(null))).toBe(true)
})

describe.each(Array.map(pages, (p) => [p.facts.key, p] as const))("the tours of %s", (_, p) => {
  it("decode, and name only anchors its markup has", () => {
    const cast = castFor(p)
    expect(cast.tours.length).toBeGreaterThanOrEqual(1)
    expect(Character.missing(p.html, cast)).toEqual([])
  })

  layer(Layer.mergeAll(Digest.layerWebCrypto, Text.layerBuiltin))((it) => {
    it.effect("arrive within 2 px of each part at each fact's own moment, on the drawn marks, with no Problem", () =>
      Effect.gen(function*() {
        for (const tour of castFor(p).tours) {
          const { chapters } = yield* perform(p, castFor(p), tour)
          for (const c of chapters) {
            expect(c.line.problems, tour.id).toEqual([])
            for (const [j, fact] of c.facts.entries()) {
              const own = Option.getOrThrowWith(ownMoment(c, j), () => new Error(`${tour.id} fact ${j}: no moment`))
              const marks = yield* marksAt(c, Duration.toMillis(own.time))
              for (const check of checksOf(fact, c.line.states[j] ?? c.line.states[0]!, c.page.snapshot)) {
                const where = `${tour.id} fact ${j} (${fact._tag} ${check.mode} ${check.part ?? ""}) at ${own.name}`
                expect(miss(check, marks, c.page.snapshot), where).toBeLessThanOrEqual(2)
                expect(offAnchor(check, c.page.snapshot), `${where}: its point is away from its part`)
                  .toBeLessThanOrEqual(2)
              }
            }
          }
        }
      }))

    it.effect("draw byte-identical stills at fixed times on two runs", () =>
      Effect.gen(function*() {
        const digest = yield* Digest.Digest
        const hash = (text: string) =>
          Effect.map(digest.digestHex(Digest.sha256, utf8.encode(text)), (hex) => String.slice(hex, 0, 16))
        for (const tour of castFor(p).tours) {
          const first = yield* hash(yield* stills(p, tour))
          expect(yield* hash(yield* stills(p, tour)), tour.id).toBe(first)
        }
      }))

    it.effect("end each move in the same place, and the tour in the same page state, in full and reduced motion", () =>
      Effect.gen(function*() {
        for (const tour of castFor(p).tours) {
          const full = yield* perform(p, castFor(p), tour)
          const reduced = yield* perform(p, castFor(p), tour, true)
          expect(reduced.chapters.length, tour.id).toBe(full.chapters.length)
          // Each move leaves the character where its state says, the state the next move starts from in either
          // form: the reduced form's marks just before the move's end within 2 px of the full form's (the full form's
          // arrival is the test above; at the end itself the next move may already have begun). The rest after the
          // last move draws the end state in both forms, so the tour's end alone would not show a reduced form that
          // lands elsewhere.
          for (const [i, c] of full.chapters.entries()) {
            const r = reduced.chapters[i]!
            for (const [j, fact] of c.facts.entries()) {
              const end = endOf(c, j)
              expect(endOf(r, j), `${tour.id} fact ${j}: its reduced move ends with the full one`).toBe(end)
              expect(
                stray(yield* marksAt(r, end - 0.5), yield* marksAt(c, end - 0.5)),
                `${tour.id} fact ${j} (${fact._tag})`
              )
                .toBeLessThanOrEqual(2)
            }
          }
          const a = touched(full.chapters, false)
          const b = touched(reduced.chapters, true)
          expect(hidden(a), tour.id).toEqual([])
          expect(hidden(b), tour.id).toEqual([])
          expect(pressed(b), tour.id).toEqual(pressed(a))
        }
      }))
  })
})
