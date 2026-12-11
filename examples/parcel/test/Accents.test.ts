/**
 * Parcel's accents (DESIGN-3 §8, §9 item 6): read off its line alone, hero-v3's as its film plans it (riding the
 * page's scroll) and another; each drawn first on its moment's frame when the script pinned that moment, and within
 * three frames of it when Parcel's manner placed it; every emote word popping out past its size, wherever its birth
 * falls between frames; its shadow on the stage's surface under its feet; and the two casts hero-v3's film draws them
 * with, which carry no moments, contacts or spans.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Film from "effect-diagram/Film"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Stage from "effect-diagram/Stage"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Rational from "effect/Rational"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Accents from "../src/Accents.ts"
import * as HeroFilm from "../src/hero/Film.ts"
import * as Hero from "../src/hero/HeroV3.ts"
import { Moving } from "../src/Motion.ts"
import { offstage } from "../src/State.ts"
import page from "./fixtures/hero-stage.json" with { type: "json" }

/** effect.website as hero-v3's host read it: its parts, the surfaces they make, and the frame. */
const snapshot: Stage.Snapshot = {
  parts: HashMap.fromIterable(Record.toEntries(page.parts)),
  surfaces: page.surfaces,
  view: page.view
}

const onPage = Layer.mergeAll(Testing.fixedText(), Stage.layerOf(snapshot))
const at30 = Effect.provideService(Script.FrameRate, Rational.makeUnsafe(30n, 1n))
const parcel = Diagram.actor(Moving)
const first = offstage(0.85, { mittens: true })

/** A frame's time at 30 a second, on the nanosecond a line keeps. */
const timeOf = (frame: number): number => Duration.toMillis(Duration.millis((frame * 1000) / 30))

/**
 * hero-v3's lines as its film plans them (the page's scroll, Parcel riding it, the camera), the accents Parcel's line
 * sets off, and its film with them: the accents under Parcel, Parcel, the accents over it, on the scroll, under the
 * camera.
 */
const hero = Effect.gen(function*() {
  const { camera, parcel: line, scroll } = yield* HeroFilm.lines
  const [accents, under, over] = yield* Effect.all(
    [Accents.table(line), Accents.under(line), Accents.over(line)],
    { concurrency: 1 }
  )
  const film = Film.make({
    cast: [under, Film.cast(line, "parcel"), over],
    width: Hero.frame.width,
    height: Hero.frame.height,
    scroll,
    camera
  })
  return { line, accents, under, over, film, camera }
})

type Filmed = Effect.Success<typeof hero>
type Accent = Filmed["accents"][number]

/** Whether a scene draws a mark of an accent's own: its id, or one under it. */
const draws = (scene: Scene.Scene, id: string): boolean =>
  Array.some(scene.marks, (m) => m.id === id || String.startsWith(m.id, `${id}/`))

/** The first of the film's frames, from three before an accent's moment to six after it, that draws the accent. */
const firstDrawn = ({ film, over, under }: Filmed, accent: Accent) => {
  const frames = Array.range(Math.max(0, accent.on.frame - 3), accent.on.frame + 6)
  const id = `${accent.under ? under.name : over.name}/${accent.id}`
  return Effect.map(
    Effect.forEach(frames, (i) => Effect.map(Film.frame(film, timeOf(i)), (f) => draws(f.scene, id)), {
      concurrency: 1
    }),
    (drawn) => Option.map(Array.findFirst(Array.zip(frames, drawn), ([, d]) => d), ([i]) => i)
  )
}

/** How big an emote word is drawn at a time: its scale. */
const scaleAt = (accent: Accent, time: number) =>
  Effect.map(
    accent.draw(Scene.empty(0, 0), time),
    (scene) =>
      Option.match(Array.findFirst(scene.marks, (m) => m.id === `${accent.id}/word`), {
        onNone: () => globalThis.Number.NaN,
        onSome: (m) => (typeof m.pose?.scale === "number" ? m.pose.scale : globalThis.Number.NaN)
      })
  )

/** The shadow the accents under Parcel cast at a time, and where its feet are then. */
const shadowAt = ({ line, under }: Filmed, time: number) =>
  Effect.map(
    Effect.all([under.scene(time), line.at(time)], { concurrency: 1 }),
    ([scene, state]) => ({
      feet: state.place,
      shadow: Option.flatMap(
        Array.findFirst(scene.marks, (m) => m.id === "shadow"),
        (m) => (m._tag === "Ellipse" ? Option.some(m) : Option.none())
      )
    })
  )

describe("Parcel's accents on hero-v3's line", () => {
  it.effect("are read off the line, each on the moment it hangs on", () =>
    Effect.gen(function*() {
      const { accents } = yield* hero
      // [id, its moment, the fact, the frame, pinned]: the dust where its feet come down (lands, and the flip, tab
      // hops, pound and stomp), afterimages over the flip and the leap, the marker under the line, the halo round the
      // copy icon, speed lines over the fall, the flip and the leap, bursts on the three hardest contacts, and
      // "!", "?" and "THUMP".
      expect(Array.map(accents, (a) => [a.id, a.on.name, a.on.fact, a.on.frame, a.on.pinned])).toEqual([
        ["dust-0", "land", 0, 21, true],
        ["dust-1", "land", 3, 110, true],
        ["dust-2", "contact", 7, 216, true],
        ["dust-3", "contact", 8, 242, true],
        ["dust-4", "contact", 9, 266, true],
        ["dust-5", "land", 12, 381, true],
        ["dust-6", "contact", 13, 408, true],
        ["dust-7", "land", 15, 469, true],
        ["dust-8", "contact", 20, 561, true],
        ["afterimage-0", "takeoff", 7, 190, false],
        ["afterimage-1", "takeoff", 12, 357, false],
        ["marker-0", "start", 17, 484, false],
        ["halo-0", "start", 4, 119, false],
        ["speed-0", "appear", 0, 2, false],
        ["speed-1", "takeoff", 7, 190, false],
        ["speed-2", "takeoff", 12, 357, false],
        ["burst-0", "contact", 7, 216, true],
        ["burst-1", "contact", 13, 408, true],
        ["burst-2", "contact", 20, 561, true],
        ["emote-0", "start", 2, 74, true],
        ["emote-1", "start", 11, 330, true],
        ["emote-2", "contact", 13, 408, true]
      ])
      expect(Array.map(Array.filter(accents, (a) => a.under), (a) => a.kind)).toEqual([
        ...Array.replicate("dust", 9),
        "afterimage",
        "afterimage"
      ])
    }).pipe(Effect.provide(onPage)))

  it.effect("on a pinned moment, are drawn first on its frame", () =>
    Effect.gen(function*() {
      const planned = yield* hero
      const pinned = Array.filter(planned.accents, (a) => a.on.pinned)
      const drawn = yield* Effect.forEach(pinned, (a) => firstDrawn(planned, a), { concurrency: 1 })
      expect(pinned.length).toBe(15)
      expect(Array.zip(Array.map(pinned, (a) => a.id), drawn)).toEqual(
        Array.map(pinned, (a) => [a.id, Option.some(a.on.frame)])
      )
    }).pipe(Effect.provide(onPage)))

  it.effect("on a derived moment, are drawn first within three frames of it", () =>
    Effect.gen(function*() {
      const planned = yield* hero
      const derived = Array.filter(planned.accents, (a) => !a.on.pinned)
      const drawn = yield* Effect.forEach(derived, (a) => firstDrawn(planned, a), { concurrency: 1 })
      const late = Array.map(
        Array.zip(derived, drawn),
        ([a, d]) => [a.id, Option.map(d, (f) => f - a.on.frame)] as const
      )
      expect(derived.length).toBe(7)
      // A takeoff's, the lean's start and the reading's are Parcel's manner's; none comes before its moment.
      expect(Array.filter(late, ([, d]) => !Option.exists(d, Number.between({ minimum: 0, maximum: 3 })))).toEqual([])
    }).pipe(Effect.provide(onPage)))

  it.effect("pop every emote word out past its size and settle it, wherever its birth falls between frames", () =>
    Effect.gen(function*() {
      const { accents } = yield* hero
      const emotes = Array.filter(accents, (a) => a.kind === "emote")
      const { pop, settle } = Accents.LOOKS.emote
      // Each word drawn on the frames of its first 0.3 s when it is born `phase` ms before a frame: some frame of the
      // pop shows it bigger than the pop's own size (the back-out overshoots), and every frame after the settle at 1.
      const broken = yield* Effect.forEach(emotes, (a) =>
        Effect.map(
          Effect.forEach(Array.range(0, 33), (phase) => {
            const ages = Array.map(Array.range(0, 8), (k) => phase + (k * 1000) / 30)
            return Effect.map(
              Effect.forEach(ages, (age) => scaleAt(a, a.start + age), { concurrency: 1 }),
              (scales) => {
                const at = Array.zip(ages, scales)
                const popped = Array.some(at, ([age, s]) => age < pop.length && s > pop.to)
                const settled = Array.every(at, ([age, s]) => age < pop.length + settle || s === 1)
                return popped && settled ? [] : [[a.id, phase] as const]
              }
            )
          }, { concurrency: 1 }),
          Array.flatten
        ), { concurrency: 1 })
      expect(emotes.length).toBe(3)
      expect(Array.flatten(broken)).toEqual([])
    }).pipe(Effect.provide(onPage)))

  it.effect("cast its shadow on the stage's surface under its feet: at them standing, below them in the air", () =>
    Effect.gen(function*() {
      const planned = yield* hero
      const apex = Option.getOrThrow(Array.findFirst(planned.line.moments, (m) => m.fact === 12 && m.name === "apex"))
      const [before, standing, flying] = yield* Effect.all(
        [shadowAt(planned, 0), shadowAt(planned, timeOf(30)), shadowAt(planned, Duration.toMillis(apex.time))],
        { concurrency: 1 }
      )
      // Offstage, before it falls in: none.
      expect(Option.isNone(before.shadow)).toBe(true)
      // On the headline's words, its feet on them: the shadow a px under the feet.
      expect(Option.map(standing.shadow, (s) => [s.cx, s.cy - 1])).toEqual(
        Option.some([standing.feet.x, standing.feet.y])
      )
      // At the top of the leap onto ▶: on a surface of the page under its feet, far below them.
      const under = Option.getOrThrow(flying.shadow)
      expect(under.cx).toBe(flying.feet.x)
      expect(under.cy - flying.feet.y).toBeGreaterThan(100)
      expect(
        Array.some(
          snapshot.surfaces,
          (s) => Math.abs(s.from.y - (under.cy - 1)) < 1e-9 && s.from.x <= flying.feet.x && flying.feet.x <= s.to.x
        )
      ).toBe(true)
    }).pipe(Effect.provide(onPage)))

  it.effect("ride hero-v3's film as two casts with no moments, contacts or spans: it sends Parcel's inputs once", () =>
    Effect.gen(function*() {
      const { camera, film, line, over, under } = yield* hero
      expect([under.name, over.name]).toEqual(["parcel-under", "parcel-over"])
      expect(Array.map([under, over], (c) => [c.moments, c.contacts, c.spans])).toEqual([[[], [], []], [[], [], []]])
      expect(Array.map([under, over], (c) => [c.rate, Duration.toMillis(c.duration)])).toEqual([
        [line.rate, Duration.toMillis(line.duration)],
        [line.rate, Duration.toMillis(line.duration)]
      ])
      expect(yield* Effect.all([under.point(4300, "feet"), over.point(4300, "feet")], { concurrency: 1 })).toEqual([
        Option.none(),
        Option.none()
      ])
      // A film of [under, parcel, over] has exactly Parcel's cues: its seven contacts, each once, from its own cast.
      expect(Array.map(film.cues, (c) => [c.frame, c.line, c.index])).toEqual(
        Array.map(line.contacts, (c) => [c.frame, "parcel", c.index])
      )
      expect(Array.map(film.cues, (c) => c.frame)).toEqual([129, 136, 216, 242, 266, 408, 561])
      // And they don't lengthen it: it lasts until the camera's last move, as it does without them.
      expect(Duration.toMillis(film.duration)).toBe(Duration.toMillis(camera.duration))
      expect(Film.length(film)).toBe(632)
    }).pipe(Effect.provide(onPage)))
})

describe("Parcel's accents on another line", () => {
  it.effect("are read off that line as they are off hero-v3's: nothing in them names a scene", () =>
    Effect.gen(function*() {
      const line = yield* Script.plan(
        Script.make([
          Script.at(1000, Script.Arrived.make({ on: "play" })),
          Script.at(2000, Script.Posed.make({ name: "thinking", toward: "copy" })),
          Script.at(3200, Script.Arrived.make({ on: "command", near: "copy" })),
          Script.at(4000, Script.Hovered.make({ part: "copy" })),
          Script.at(4200, Script.Pressed.make({ part: "copy" })),
          Script.at(5000, Script.Posed.make({ name: "notice", toward: "play" })),
          Script.at(6200, Script.Arrived.make({ on: "play" })),
          Script.at(7100, Script.Pressed.make({ part: "play", by: "pound" })),
          Script.at(8400, Script.Pressed.make({ part: "tab:Schedule", by: "flip" }))
        ]),
        parcel,
        first
      ).pipe(at30)
      const accents = yield* Accents.table(line)
      expect(line.problems).toEqual([])
      // Its fall, two long hops, a pound and a flip: dust on each, afterimages over the hops and the flip, speed lines
      // over the fall and the hops, a burst on the pound alone (the flip's contact is softer), and the halo, "?", "!"
      // and "THUMP" as before.
      expect(Array.map(accents, (a) => [a.id, a.on.name, a.on.fact, a.on.frame])).toEqual([
        ["dust-0", "land", 0, 30],
        ["dust-1", "land", 2, 96],
        ["dust-2", "land", 6, 186],
        ["dust-3", "contact", 7, 213],
        ["dust-4", "contact", 8, 252],
        ["afterimage-0", "takeoff", 2, 65],
        ["afterimage-1", "takeoff", 6, 155],
        ["afterimage-2", "takeoff", 8, 234],
        ["halo-0", "start", 3, 110],
        ["speed-0", "appear", 0, 1],
        ["speed-1", "takeoff", 2, 65],
        ["speed-2", "takeoff", 6, 155],
        ["burst-0", "contact", 7, 213],
        ["emote-0", "start", 1, 60],
        ["emote-1", "start", 5, 150],
        ["emote-2", "contact", 7, 213]
      ])
    }).pipe(Effect.provide(onPage)))
})
