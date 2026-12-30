/**
 * `Frames.stream` over a rasterizer of the tests' own: how many frames a length and a rate give and when each is, what
 * a film is asked and when, a frame like the one before, the order of frames drawn at once, the buffers they are drawn
 * into, what is refused, and what is closed when a stream ends early.
 */
import * as Frames from "@effect-diagram/render/Frames"
import * as Png from "@effect-diagram/render/Png"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Units from "@effect-diagram/scene/Units"
import * as Viewport from "@effect-diagram/scene/Viewport"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Metric from "effect/Metric"
import * as Record from "effect/Record"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Tracer from "effect/Tracer"
import { collected, numberIn, over, shownBy, type Studio, studio } from "./studio.ts"
import { drawn, read, rect, sceneOf, tagged } from "./svgText.ts"

/** A scene whose box is `x` from the left: no two alike. */
const at = (x: number): Scene.Scene => sceneOf([rect({ x })])

/** Where the box is in the drawing a frame shows. */
const xOf = (by: Studio, frame: Frames.Frame | undefined): number =>
  Number(drawn(read(shownBy(by, frame).svg), "box").attributes["x"])

describe("Frames.times", () => {
  const still = () => at(0)
  const cases: ReadonlyArray<readonly [string, number, Units.Fps | undefined, ReadonlyArray<number>]> = [
    ["a length between two frames ends on the end itself", 100, 30, [0, 1000 / 30, 2000 / 30, 100]],
    ["a length that is a frame's own time ends on that frame", 200, 10, [0, 100, 200]],
    ["a ratio's frames are apart by its own time", 100, [30000, 1001], [0, 1001 / 30, 2002 / 30, 100]],
    ["no rate is 30 a second", 50, undefined, [0, 1000 / 30, 50]],
    ["a rate of nothing is 30 a second", 50, 0, [0, 1000 / 30, 50]],
    ["a rate below nothing is 30 a second", 50, -5, [0, 1000 / 30, 50]],
    ["a ratio over nothing is 30 a second", 50, [30, 0], [0, 1000 / 30, 50]],
    ["no length is one frame", 0, 30, [0]],
    ["a length below nothing is one frame", -80, 30, [0]],
    ["a length that is no number is one frame", NaN, 30, [0]],
    ["a length without end is one frame", Infinity, 30, [0]]
  ]
  it.each(cases)("%s", (_, durationMs, fps, expected) => {
    const times = Frames.times(over(durationMs, still), fps)
    expect(times).toHaveLength(expected.length)
    for (const [i, ms] of times.entries()) expect(ms).toBeCloseTo(expected[i] ?? NaN, 9)
    expect(times[times.length - 1]).toBe(expected[expected.length - 1])
  })

  it("takes its rate first too, for a pipe", () => {
    expect(Frames.times(10)(over(200, still))).toEqual([0, 100, 200])
  })
})

it("knows what can be filmed: a length in ms, and the scene at each", () => {
  const sample = () => at(0)
  const asked = [
    { durationMs: 5, sample },
    { sample },
    { durationMs: 5 },
    { durationMs: "5", sample },
    {
      durationMs: 5,
      sample: 5
    },
    null,
    5
  ]
  expect(Array.map(asked, Frames.isSeekable)).toEqual([true, false, false, false, false, false, false])
})

describe("each frame", () => {
  it.effect("shows the scene at its time, with its place, its time and its size in pixels", () =>
    Effect.gen(function*() {
      const by = studio()
      // 33.4 by 21 px at 1.5: 50.1 by 31.5 pixels, which the rasterizer makes whole.
      const film = over(250, (ms) => ({ ...at(ms / 10), width: 33.4, height: 21 }))
      const frames = yield* collected(Frames.stream({ fps: 10, scale: 1.5 })(film), by)
      expect(Array.map(frames, (f) => [f.index, f.timeMs, xOf(by, f), f.repeat])).toEqual([
        [0, 0, 0, false],
        [1, 100, 10, false],
        [2, 200, 20, false],
        [3, 250, 25, false]
      ])
      expect(Array.map(frames, (f) => [f.width, f.height, f.data.length])).toEqual(
        Array.makeBy(4, () => [51, 32, 51 * 32 * 4])
      )
      expect(Array.map(by.sessions, (s) => [s.options.scale, s.options.format])).toEqual([[1.5, "rgba"]])
    }))

  it.effect("is drawn at a pixel a px unless told, and is one for a still", () =>
    Effect.gen(function*() {
      const by = studio()
      const frames = yield* collected(Frames.stream(over(0, () => at(4))), by)
      expect(Array.map(frames, (f) => [f.index, f.timeMs, f.width, f.height])).toEqual([[0, 0, 200, 120]])
      expect(by.sessions[0]?.options.scale).toBe(1)
    }))

  it.effect("comes in order, however long the one before it takes", () =>
    Effect.gen(function*() {
      const second = yield* Deferred.make<void>()
      const by: Studio = studio({
        concurrency: 2,
        // The first is done only once the second is.
        before: ({ number }) =>
          number === 1
            ? Deferred.await(second)
            : number === 2
            ? Effect.asVoid(Deferred.succeed(second, undefined))
            : Effect.void
      })
      const frames = yield* collected(Frames.stream(over(300, at), { fps: 10 }), by)
      expect(Array.map(frames, (f) => [f.index, xOf(by, f)])).toEqual([[0, 0], [1, 100], [2, 200], [3, 300]])
    }))

  it.effect("that shows what the one before shows is not drawn, and carries the same bytes", () =>
    Effect.gen(function*() {
      const by = studio()
      const still = at(7)
      // The same scene, then one written the same, then another, then the first again.
      const shown = [still, still, { ...still }, at(8), still]
      const read = Metric.value(Frames.metrics.repeats)
      const before = yield* read
      const frames = yield* collected(Frames.stream(over(400, (ms) => shown[ms / 100] ?? still), { fps: 10 }), by)
      expect(Array.map(frames, (f) => [f.index, f.repeat, numberIn(f.data)])).toEqual([
        [0, false, 1],
        [1, true, 1],
        [2, true, 1],
        [3, false, 2],
        [4, false, 3]
      ])
      expect(frames[2]?.data).toBe(frames[0]?.data)
      expect(Array.map(frames, (f) => [f.width, f.height])).toEqual(Array.makeBy(5, () => [200, 120]))
      expect((yield* read).count - before.count).toBe(2)
    }))

  /** What is behind the marks of a film's one frame. */
  const behind = (film: Frames.Seekable, options?: Frames.Options) => {
    const by = studio()
    return Effect.map(collected(Frames.stream(film, options), by), (frames) =>
      Array.map(
        Array.filter(tagged(read(shownBy(by, frames[0]).svg), "rect"), (r) => r.attributes["width"] === "100%"),
        (r) => r.attributes["fill"]
      ))
  }
  const film = over(0, () => ({ ...at(0), palette: { canvas: { light: "#fefdfc", dark: "#030201" } } }))
  const filmed: Frames.Seekable = { ...film, viewport: Viewport.make({ width: 200, height: 120, backdrop: "#778899" }) }
  it.effect.each<readonly [string, Frames.Seekable, Frames.Options | undefined, ReadonlyArray<string>]>([
    ["the canvas", film, undefined, ["#fefdfc"]],
    ["the dark canvas in the dark scheme", film, { scheme: "dark" }, ["#030201"]],
    ["the backdrop of the film's viewport", filmed, undefined, ["#778899"]],
    ["the background asked for, over the backdrop", filmed, { background: "#223344" }, ["#223344"]],
    ["nothing, for a clear background", filmed, { background: "transparent" }, []]
  ])(
    "lies on %s",
    ([, film, options, expected]) => Effect.map(behind(film, options), (found) => expect(found).toEqual(expected))
  )
})

describe("what a film is asked", () => {
  /** A film `durationMs` long that notes what it is asked, by tick where `ticks`. */
  const noting = (durationMs: number, more: Partial<Frames.Seekable> & { readonly ticks?: boolean } = {}) => {
    const asked: Array<string> = []
    const { ticks = false, ...rest } = more
    const film: Frames.Seekable = {
      durationMs,
      sample: (ms) => {
        asked.push(`at ${ms}`)
        return at(ms)
      },
      ...(ticks && {
        atFrame: (tick: number, fps: Units.Fps) => {
          asked.push(`tick ${tick} of ${JSON.stringify(fps)}`)
          return at(tick)
        }
      }),
      ...rest
    }
    return { asked, film }
  }
  const NOTHING: Scene.Manifest = { fonts: [], images: new Map(), grains: [], dynamic: false }

  it.effect("is each tick, and the end itself where the last tick falls past it", () =>
    Effect.gen(function*() {
      const past = noting(100, { ticks: true })
      yield* collected(Frames.stream(past.film, { fps: [30000, 1001] }), studio())
      const rate = "[30000,1001]"
      expect(past.asked).toEqual([`tick 0 of ${rate}`, `tick 1 of ${rate}`, `tick 2 of ${rate}`, "at 100"])
      const even = noting(200, { ticks: true })
      yield* collected(Frames.stream(even.film, { fps: 10 }), studio())
      expect(even.asked).toHaveLength(3)
      expect(even.asked[2]).toMatch(/^tick 2 of /)
    }))

  it.effect("comes before the session where it gives no manifest, and as each is drawn where it does", () =>
    Effect.gen(function*() {
      const read = (manifest: Scene.Manifest | undefined) => {
        const by = studio()
        const film: Frames.Seekable = {
          durationMs: 300,
          sample: (ms) => {
            by.calls.push(`at ${ms}`)
            return at(ms)
          },
          ...(manifest !== undefined && { manifest: () => manifest })
        }
        return Effect.as(collected(Frames.stream(film, { fps: 10 }), by), by.calls)
      }
      const through = [
        "at 0",
        "at 100",
        "at 200",
        "at 300",
        "open",
        "render 1",
        "render 2",
        "render 3",
        "render 4",
        "close"
      ]
      expect(yield* read(undefined)).toEqual(through)
      // Its frames may name what the manifest does not: they are read through all the same.
      expect(yield* read({ ...NOTHING, dynamic: true })).toEqual(through)
      const given = yield* read(NOTHING)
      expect(given[0]).toBe("open")
      expect(Array.filter(given, (c) => String.startsWith(c, "at "))).toEqual(["at 0", "at 100", "at 200", "at 300"])
      // The last is read only once some are drawn.
      expect(given.indexOf("at 300")).toBeGreaterThan(given.indexOf("render 1"))
    }))

  it.effect("is each scene once, and once more those past the first 1,024, which it does not keep", () =>
    Effect.gen(function*() {
      let read = 0
      const still = Scene.empty(10, 10)
      const film = over(1099, () => {
        read++
        return still
      })
      expect(yield* collected(Frames.stream(film, { fps: 1000 }), studio())).toHaveLength(1100)
      // All 1,100 for what the frames need together, and the last 76 again to be drawn.
      expect(read).toBe(1176)
    }))
})

describe("what a stream refuses", () => {
  const why = (options: Frames.Options, by: Studio) =>
    Effect.map(Effect.flip(collected(Frames.stream(over(100, at), options), by)), (e) => {
      expect(e).toBeInstanceOf(Png.PngError)
      return e.message
    })

  it.effect.each([0, -1, NaN, Infinity])("is a scale of %s, before a session opens", (scale) =>
    Effect.gen(function*() {
      const by = studio()
      expect(yield* why({ scale }, by)).toBe(`scale must be a positive finite number, got ${scale}`)
      expect(by.calls).toEqual([])
    }))

  it.effect("is raw frames from a rasterizer that opens no sessions", () =>
    Effect.gen(function*() {
      const by = studio({ sessions: false })
      expect(yield* why({}, by)).toBe("this rasterizer opens no sessions, so it draws PNG frames only")
      expect(by.calls).toEqual([])
    }))
})

it.effect("a rasterizer with no sessions draws each PNG frame by itself, its size read from the PNG", () =>
  Effect.gen(function*() {
    const by = studio({ sessions: false })
    const frames = yield* collected(Frames.stream(over(200, at), { fps: 10, scale: 1.5, format: "png" }), by)
    expect(Array.map(frames, (f) => [f.index, f.width, f.height])).toEqual([[0, 300, 180], [1, 300, 180], [
      2,
      300,
      180
    ]])
    expect(Array.map(by.rasterized, (r) => [r.options.scale, r.options.images])).toEqual(
      Array.makeBy(3, () => [1.5, undefined])
    )
    expect(Array.map(by.rasterized, (r) => drawn(read(r.svg), "box").attributes["x"])).toEqual(["0", "100", "200"])
  }))

describe("a session", () => {
  const stopped = (
    run: (
      frames: Stream.Stream<Frames.Frame, Png.PngError | Text.FontError, Png.Rasterizer | Text.Fonts>,
      by: Studio
    ) => Effect.Effect<unknown, never, Png.Rasterizer | Text.Fonts>,
    by: Studio = studio()
  ) =>
    Effect.gen(function*() {
      yield* run(Frames.stream(over(10_000, at), { fps: 10 }), by).pipe(
        Effect.provide([by.layer, Text.layerFontsBuiltin])
      )
      expect(Array.map(by.sessions, (s) => s.closed)).toEqual([true])
      expect(by.calls[by.calls.length - 1]).toBe("close")
      return by.drawings.length
    })

  it.effect("closes when the stream is stopped early, the rest undrawn", () =>
    Effect.gen(function*() {
      const drawn = yield* stopped((frames) => Effect.orDie(Stream.runDrain(Stream.take(frames, 3))))
      expect(drawn).toBeGreaterThanOrEqual(3)
      expect(drawn).toBeLessThan(20)
    }))

  it.effect("closes when a drawing fails, which is why the stream fails", () =>
    Effect.gen(function*() {
      const broken = new Png.PngError({ reason: "out of ink" })
      const by = studio({ before: ({ number }) => (number === 3 ? Effect.fail(broken) : Effect.void) })
      yield* stopped(
        (frames) => Effect.map(Effect.exit(Stream.runDrain(frames)), (exit) => expect(exit).toEqual(Exit.fail(broken))),
        by
      )
      expect(by.drawings).toHaveLength(3)
    }))

  it.effect("closes when its reader is interrupted in the middle of a drawing", () =>
    Effect.gen(function*() {
      const drawing = yield* Deferred.make<void>()
      const by = studio({
        before: ({ number }) =>
          number === 2 ? Effect.andThen(Deferred.succeed(drawing, undefined), Effect.never) : Effect.void
      })
      yield* stopped((frames) =>
        Effect.gen(function*() {
          const reader = yield* Effect.forkChild(Stream.runDrain(frames))
          yield* Deferred.await(drawing)
          yield* Fiber.interrupt(reader)
        }), by)
      expect(by.drawings).toHaveLength(2)
    }))
})

describe("a frame's buffer", () => {
  /** A film drawn with `each` run on every frame as it comes: which drawings were handed a buffer some frame held. */
  const drawnInto = (
    by: Studio,
    scenes: ReadonlyArray<Scene.Scene>,
    options: Frames.Options,
    each: (f: Frames.Frame) => Effect.Effect<void>
  ) =>
    Effect.gen(function*() {
      const film = over((scenes.length - 1) * 100, (ms) => scenes[Math.round(ms / 100)] ?? at(0))
      yield* Stream.runForEach(Frames.stream(film, { fps: 10, ...options }), each).pipe(
        Effect.provide([by.layer, Text.layerFontsBuiltin])
      )
      return Array.map(by.drawings, (d) => d.target)
    })
  const moving = Array.map(Array.range(0, 11), at)

  it.effect("is drawn into again once given back: two buffers for all of a film", () =>
    Effect.gen(function*() {
      const read = Metric.value(Frames.metrics.allocatedBytes)
      const before = yield* read
      const buffers = new Set<ArrayBufferLike>()
      const targets = yield* drawnInto(studio(), moving, {}, (f) => {
        buffers.add(f.data.buffer)
        return f.release
      })
      expect(buffers.size).toBeLessThanOrEqual(4)
      expect(targets[0]).toBeUndefined()
      expect(Array.filter(targets, (t) => t !== undefined).length).toBe(12 - buffers.size)
      expect((yield* read).count - before.count).toBe(buffers.size * 200 * 120 * 4)
    }))

  it.effect("is its own while it is not given back", () =>
    Effect.gen(function*() {
      expect(yield* drawnInto(studio(), moving, {}, () => Effect.void)).toEqual(Array.makeBy(12, () => undefined))
    }))

  it.effect("is not handed over to draw a PNG into", () =>
    Effect.gen(function*() {
      const targets = yield* drawnInto(studio(), moving, { format: "png" }, (f) => f.release)
      expect(targets).toEqual(Array.makeBy(12, () => undefined))
    }))

  it.effect("is held by every frame that shows it: a repeat still to be written keeps it", () =>
    Effect.gen(function*() {
      const still = at(3)
      const held: Array<Frames.Frame> = []
      const targets = yield* drawnInto(studio(), [still, still, ...moving], {}, (f) => {
        if (f.index > 1) return Effect.void
        held.push(f)
        // The first is given back, twice over; the one that repeats it is not.
        return f.index === 0 ? Effect.andThen(f.release, f.release) : Effect.void
      })
      expect(held[1]?.data).toBe(held[0]?.data)
      expect(targets).toEqual(Array.makeBy(13, () => undefined))
    }))

  it.effect("is kept for a later frame when the session draws into another", () =>
    Effect.gen(function*() {
      const targets = yield* drawnInto(studio({ fills: false }), moving, {}, (f) => f.release)
      const handed = Array.filter(targets, (t) => t !== undefined)
      expect(handed.length).toBeGreaterThan(6)
      // At most two wait at a time, so the same ones come round.
      expect(new Set(handed).size).toBeLessThanOrEqual(3)
    }))
})

it.effect("a stream tells its span what it was asked, what drew it and what it drew", () =>
  Effect.gen(function*() {
    const spans: Array<Tracer.Span> = []
    const tracer = Tracer.make({
      span: (options) => {
        const span = Tracer.nativeTracer.span(options)
        spans.push(span)
        return span
      }
    })
    const still = at(3)
    const film = over(400, (ms) => (ms < 150 ? still : at(ms)))
    yield* collected(Frames.stream(film, { fps: [20, 2], scale: 0.5, reuse: "exact" }), studio()).pipe(
      Effect.withTracer(tracer)
    )
    const span = Array.filter(spans, (s) => s.name === "effect-diagram/Frames/stream")[0]
    expect(Record.fromEntries(span?.attributes ?? [])).toEqual({
      ...{ frames: 5, fps: 10, scale: 0.5, format: "rgba", reuse: "exact" },
      ...{ engine: "studio", sessions: true, concurrency: 1, pictures: 0, fonts: 0, grains: 0 },
      // Five frames, one a repeat; four drawn at 100 by 60, none given back.
      ...{ drawn: 4, repeated: 1, layers: 0, width: 100, height: 60, allocatedBytes: 4 * 24_000, refilledBytes: 0 }
    })
  }))
