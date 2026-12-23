/**
 * What drawing tells of itself: each PNG, each stream of frames and each video on its span, with what it was asked, what
 * drew it and what came of it; each frame a worker drew on a span of its own, with its wait, the pool's counts and the
 * bytes handed over and copied; and the assets' cache as hits and misses, keyed by addresses with nothing secret in
 * them. Each runs for real (resvg in WASM, a pool of workers that speak the workers' protocol, a web of the test's own,
 * a fake ffmpeg), and draws the same observed as not.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Assets from "effect-diagram/Assets"
import * as Frames from "effect-diagram/Frames"
import * as Look from "effect-diagram/Look"
import * as Observe from "effect-diagram/Observe"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Video from "effect-diagram/Video"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Fiber from "effect/Fiber"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import * as Tracer from "effect/Tracer"
import { poolSession } from "../../render/src/internal/render/pool.ts"
import { ffmpeg, folder, type Spawned } from "./cliHost.ts"
import { type Ask, type Fake, fakeWorkers, SETUP } from "./fakeWorkers.ts"
import { rasterizer } from "./host.ts"

/** The library's events this file tells apart. */
const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
const isCacheOp = /*#__PURE__*/ eventIs("CacheOp")
const isWideEvent = /*#__PURE__*/ eventIs("WideEvent")

/** A 1×1 PNG. */
const DOT = Result.getOrThrow(
  Base64.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=")
)

/** `self` observed: what it gives, and what a capture kept of it. */
const observed = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.gen(function*() {
    const capture = yield* Observe.makeCapture({ service: "test" })
    const tracer = capture.tracer(yield* Tracer.Tracer)
    const seen = yield* self.pipe(Observe.withSink(capture.recorder), Effect.withTracer(tracer))
    return [seen, capture] as const
  })

/** The wide events of a unit a capture kept. */
const widesOf = (capture: Observe.Capture, unit: string) =>
  Array.flatMap(capture.recorder.snapshot(), (e) => (isWideEvent(e.event) && e.event.unit === unit ? [e.event] : []))

/** The spans of a name a capture kept, as they ended. */
const spansOf = (capture: Observe.Capture, name: string) =>
  Array.filter(capture.spans(), (s) => s.name === `effect-diagram/${name}`)

/** The cache operations a recorder kept, as `op key`. */
const cacheOf = (r: Observe.FlightRecorder) =>
  Array.flatMap(
    r.snapshot(),
    (e) => (isCacheOp(e.event) && e.event.cache === "render/assets" ? [`${e.event.op} ${e.event.key}`] : [])
  )

/** A 200 by 100 scene on the standard look: a box and, when given, a picture. */
const card = (marks: ReadonlyArray<Scene.Mark> = []): Scene.Scene =>
  Scene.repaint({
    ...Scene.empty(200, 100),
    type: "test",
    title: "t",
    description: "d",
    marks: [
      { _tag: "Rect", id: "box", role: "node", x: 20, y: 20, width: 60, height: 40, paint: { fill: "#3a7" } },
      ...marks
    ]
  }, Look.standard)

/** An address with a query a cache key must not carry. */
const PICTURE = "https://pictures.invalid/dot.png?token=secret#top"

const picture: Scene.Mark = {
  _tag: "Image",
  id: "pic",
  role: "node",
  x: 100,
  y: 20,
  width: 40,
  height: 40,
  href: PICTURE
}

layer(Layer.merge(rasterizer, Text.layerFontsBuiltin))("Png and Frames, observed", (it) => {
  it.effect("tell each PNG on its span, its bytes the same observed as not", () =>
    Effect.gen(function*() {
      const plain = yield* Png.write(card(), { scale: 1 })
      const [seen, capture] = yield* observed(Png.write(card(), { scale: 1 }))
      expect(seen).toEqual(plain)
      const [png, ...more] = spansOf(capture, "Png/write")
      expect(more).toEqual([])
      expect(png?.ok).toBe(true)
      expect(png?.attrs).toMatchObject({
        engine: "resvg-wasm",
        scale: 1,
        sceneWidth: 200,
        sceneHeight: 100,
        marks: 1,
        pictures: 0,
        width: 200,
        height: 100,
        bytes: seen.length
      })
      expect(png?.attrs["svgChars"]).toBeGreaterThan(0)
      // A PNG that is not drawn is told as such, with no bytes.
      const [, broken] = yield* observed(Effect.flip(Png.write(card(), { scale: 0 })))
      const [failed] = spansOf(broken, "Png/write")
      expect(failed?.ok).toBe(false)
      expect(failed?.attrs["bytes"]).toBeUndefined()
    }))

  it.effect("tell a picture read once and kept: a miss, then a hit, keyed with no query", () =>
    Effect.gen(function*() {
      const scene = card([picture])
      const twice = Effect.gen(function*() {
        const first = yield* Png.write(scene, { scale: 1 })
        const second = yield* Png.write(scene, { scale: 1 })
        return [first, second] as const
      }).pipe(Effect.provide(Assets.layerMemory({ [PICTURE]: DOT })))
      const plain = yield* twice
      const [seen, capture] = yield* observed(twice)
      expect(seen).toEqual(plain)
      expect(cacheOf(capture.recorder)).toEqual([
        "miss https://pictures.invalid/dot.png",
        "hit https://pictures.invalid/dot.png"
      ])
      expect(Array.map(spansOf(capture, "Png/write"), (s) => s.attrs["pictures"])).toEqual([1, 1])
    }))

  it.effect("tell a stream of frames on one span, its frames the same observed as not", () =>
    Effect.gen(function*() {
      const still = card()
      const moved = card([{ _tag: "Rect", id: "dot", role: "node", x: 150, y: 70, width: 10, height: 10 }])
      // At 10 frames a second over 300 ms: the still scene at 0 and 100 ms (the second repeats the first), then moved.
      const timeline: Frames.Seekable = { durationMs: 300, sample: (ms) => (ms < 150 ? still : moved) }
      const run = Frames.stream(timeline, { fps: 10 }).pipe(
        Stream.map((f) => [f.repeat, f.width, f.height, globalThis.Array.from(f.data)] as const),
        Stream.runCollect
      )
      const plain = yield* run
      const [seen, capture] = yield* observed(run)
      expect(seen).toEqual(plain)
      const repeats = Array.filter(seen, ([repeat]) => repeat).length
      expect(repeats).toBeGreaterThan(0)
      const [batch, ...more] = spansOf(capture, "Frames/stream")
      expect(more).toEqual([])
      expect(batch?.ok).toBe(true)
      expect(batch?.attrs).toMatchObject({
        frames: seen.length,
        drawn: seen.length - repeats,
        repeated: repeats,
        fps: 10,
        scale: 1,
        format: "rgba",
        reuse: "moving",
        engine: "resvg-wasm",
        sessions: true,
        concurrency: 1,
        width: 200,
        height: 100,
        pictures: 0
      })
      // Every drawn frame's bytes, in a buffer of its own or one given back.
      const fields = batch?.attrs ?? {}
      expect(Number(fields["allocatedBytes"]) + Number(fields["refilledBytes"])).toBe(
        (seen.length - repeats) * 200 * 100 * 4
      )
    }))

  it.effect("tell a stream stopped early, with the frames it drew", () =>
    Effect.gen(function*() {
      const timeline: Frames.Seekable = { durationMs: 1000, sample: () => card() }
      const [taken, capture] = yield* observed(
        Frames.stream(timeline, { fps: 10 }).pipe(Stream.take(1), Stream.runCollect)
      )
      expect(taken).toHaveLength(1)
      const [batch] = spansOf(capture, "Frames/stream")
      expect(batch?.attrs["frames"]).toBe(11)
      expect(Number(batch?.attrs["drawn"])).toBeGreaterThanOrEqual(1)
    }))

  it.effect("tell a stream whose setup fails as a span that failed, with what it was asked", () =>
    Effect.gen(function*() {
      const timeline: Frames.Seekable = { durationMs: 1000, sample: () => card() }
      const [failed, capture] = yield* observed(
        Effect.flip(Stream.runCollect(Frames.stream(timeline, { fps: 10, scale: 0 })))
      )
      expect(failed._tag).toBe("PngError")
      expect(Array.map(spansOf(capture, "Frames/stream"), (s) => [s.ok, s.attrs])).toEqual([[false, {
        frames: 11,
        fps: 10,
        scale: 0,
        format: "rgba",
        reuse: "moving"
      }]])
    }))
})

/**
 * Workers that answer as a thread does (`fakeWorkers.ts`): each frame 2 by 2 pixels filled with its SVG's length, into
 * the buffer it was handed when there is one. Frames are answered once `together` of them are being drawn, so a pool of
 * that many is seen with every worker busy. A frame of `hang` is never answered (`hung` says it was asked), and one of
 * `crash` fails its worker as a thread.
 */
const workers = (hung: Deferred.Deferred<void>, together: number) => {
  const drawing: Array<Deferred.Deferred<void>> = []
  return fakeWorkers({
    draw: ({ svg, target }: Ask, fake: Fake) =>
      Effect.gen(function*() {
        if (svg === "hang") {
          yield* Deferred.succeed(hung, undefined)
          return yield* Effect.never
        }
        if (svg === "crash") {
          fake.break("the thread died")
          return yield* Effect.never
        }
        const turn = Deferred.makeUnsafe<void>()
        drawing.push(turn)
        if (drawing.length >= together) { for (const d of drawing.splice(0)) Deferred.doneUnsafe(d, Effect.void) }
        yield* Deferred.await(turn)
        const data = target ?? new Uint8Array(16)
        data.fill(svg.length % 256)
        return { data, width: 2, height: 2, filled: target !== undefined }
      })
  })
}

describe("The worker pool, observed", () => {
  /** Six frames through a pool of two, three at once, each handed a buffer of 16 bytes and a picture of 4. */
  const six = Effect.scoped(Effect.gen(function*() {
    const session = yield* poolSession(2, SETUP)
    return yield* Effect.forEach(
      Array.range(0, 5),
      (i) =>
        Effect.map(
          session.render(
            `<svg>${i}</svg>`,
            new Map([["https://effect-diagram.invalid/0", new Uint8Array(4)]]),
            new Uint8Array(16)
          ),
          (f) => [f.width, f.height, globalThis.Array.from(f.data)]
        ),
      { concurrency: 3 }
    )
  }))

  it.effect("tells each frame's wait, the pool's counts, the bytes handed over and copied, and each setup", () =>
    Effect.gen(function*() {
      const hung = yield* Deferred.make<void>()
      const plain = yield* Effect.provide(six, workers(hung, 2).layer)
      const { layer, made } = workers(hung, 2)
      const [seen, capture] = yield* observed(Effect.provide(six, layer))
      expect(seen).toEqual(plain)
      // Two workers, each started once.
      expect(made).toHaveLength(2)
      expect(spansOf(capture, "Png/setup")).toHaveLength(2)
      const frames = Array.map(spansOf(capture, "Png/worker"), (s) => s.attrs)
      expect(frames).toHaveLength(6)
      for (const f of frames) {
        // Lent: at least the frame's own worker in use, never more than the pool holds. Handed over: the 16-byte
        // buffer. Copied: the SVG's characters and the picture's 4 bytes.
        expect(f).toMatchObject({ pool: "render/workers", handed: 16, cloned: "<svg>0</svg>".length + 4 })
        expect(Number(f["waitMs"])).toBeGreaterThanOrEqual(0)
        expect(Number(f["used"])).toBeGreaterThanOrEqual(1)
        expect(Number(f["idle"]) + Number(f["used"])).toBeLessThanOrEqual(2)
        expect(Number(f["pending"])).toBeGreaterThanOrEqual(0)
      }
      // Two frames drawn at once: one saw both workers in use.
      expect(Array.some(frames, (f) => f["used"] === 2)).toBe(true)
      expect(Array.map(made, (w) => w.terminated)).toEqual([true, true])
    }))

  it.effect("tells a frame whose worker fails as a thread, and the worker started in its place", () =>
    Effect.gen(function*() {
      const hung = yield* Deferred.make<void>()
      const { layer, made } = workers(hung, 1)
      const [, capture] = yield* observed(
        Effect.scoped(Effect.gen(function*() {
          const session = yield* poolSession(1, SETUP)
          expect((yield* Effect.flip(session.render("crash"))).reason).toContain("the thread died")
          // The next frame is drawn by the worker started in the failed one's place.
          const next = yield* session.render("<svg/>")
          expect(next.width).toBe(2)
        })).pipe(Effect.provide(layer))
      )
      expect(Array.map(spansOf(capture, "Png/worker"), (s) => s.ok)).toEqual([false, true])
      expect(spansOf(capture, "Png/setup")).toHaveLength(2)
      expect(Array.map(made, (w) => w.terminated)).toEqual([true, true])
    }))

  it.effect("tells a frame interrupted on its worker, the worker kept for the next", () =>
    Effect.gen(function*() {
      const hung = yield* Deferred.make<void>()
      const { layer, made } = workers(hung, 1)
      const [, capture] = yield* observed(
        Effect.scoped(Effect.gen(function*() {
          const session = yield* poolSession(1, SETUP)
          const fiber = yield* Effect.forkChild(session.render("hang"))
          yield* Deferred.await(hung)
          yield* Fiber.interrupt(fiber)
          expect((yield* session.render("<svg/>")).width).toBe(2)
        })).pipe(Effect.provide(layer))
      )
      const interrupted = Array.map(spansOf(capture, "Png/worker"), (s) => s.attrs["effect.fiber.interrupted"])
      expect(interrupted).toEqual([true, undefined])
      expect(spansOf(capture, "Png/setup")).toHaveLength(1)
      expect(made).toHaveLength(1)
    }))

  it.effect("tells the buffer a frame handed over when the worker answers it with a failure", () =>
    Effect.gen(function*() {
      const { layer } = fakeWorkers({ draw: () => Effect.fail(new Png.PngError({ reason: "out of memory" })) })
      const [failed, capture] = yield* observed(
        Effect.scoped(
          Effect.flatMap(
            poolSession(1, SETUP),
            (s) => Effect.flip(s.render("<svg/>", undefined, new Uint8Array(16)))
          )
        ).pipe(Effect.provide(layer))
      )
      expect(failed.reason).toBe("out of memory")
      expect(Array.map(spansOf(capture, "Png/worker"), (s) => [s.ok, s.attrs["cloned"], s.attrs["handed"]])).toEqual([
        [false, "<svg/>".length, 16]
      ])
    }))

  it.effect("tells a setup's length by the clock it ran under", () =>
    Effect.gen(function*() {
      const gate = { asked: yield* Deferred.make<void>(), open: yield* Deferred.make<void>() }
      const { layer } = fakeWorkers({ draw: () => Effect.never, gate })
      const [, capture] = yield* observed(
        Effect.scoped(Effect.gen(function*() {
          yield* poolSession(1, SETUP)
          yield* Deferred.await(gate.asked)
          yield* TestClock.adjust("5 millis")
          yield* Deferred.succeed(gate.open, undefined)
          for (let turn = 0; turn < 20; turn++) yield* Effect.yieldNow
        })).pipe(Effect.provide(layer))
      )
      expect(Array.map(spansOf(capture, "Png/setup"), (s) => s.ms)).toEqual([5])
    }))
})

/** An answer of the test's web: its status, headers and bytes. */
interface Answer {
  readonly status: number
  readonly headers?: Record<string, string>
  readonly body?: Uint8Array
}

/**
 * A web of the test's own: each address answers its list in turn (the last again once it runs out), a 1×1 PNG where
 * it has none. `asked` is done once the first request is.
 */
const web = (answers: Readonly<Record<string, ReadonlyArray<Answer>>>, asked?: Deferred.Deferred<void>) => {
  const counts = new Map<string, number>()
  return Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.sync(() => {
        const n = counts.get(url.href) ?? 0
        counts.set(url.href, n + 1)
        const list = answers[url.href] ?? []
        const answer = list[Math.min(n, list.length - 1)] ?? { status: 200, body: DOT }
        if (asked !== undefined) Deferred.doneUnsafe(asked, Effect.void)
        return HttpClientResponse.fromWeb(
          request,
          new Response(new Uint8Array(answer.body ?? []), {
            status: answer.status,
            headers: answer.headers ?? { "content-type": "image/png" }
          })
        )
      })
    )
  )
}

/** What `href` resolves to through `layerHttp(options)` over `answers`. */
const fetched = (
  hrefs: ReadonlyArray<string>,
  options: Partial<Assets.HttpAssetsOptions>,
  answers: Readonly<Record<string, ReadonlyArray<Answer>>> = {},
  asked?: Deferred.Deferred<void>
) =>
  Effect.gen(function*() {
    const assets = yield* Assets.Assets
    return yield* Effect.forEach(hrefs, (href) => Effect.map(assets.resolve(href), (p) => p.mime), {
      concurrency: 1
    })
  }).pipe(Effect.provide(Assets.layerHttp({ allow: () => true, ...options }).pipe(Layer.provide(web(answers, asked)))))

describe("Assets, observed", () => {
  it.effect("tell each lookup as a hit or a miss, a data URL by its kind and length", () =>
    Effect.gen(function*() {
      const a = "https://cdn.test/a.png?sig=1"
      const b = "https://cdn.test/b.png#part"
      const data = `data:image/png;base64,${Base64.encode(DOT)}`
      const hrefs = [a, b, a, a, data]
      const plain = yield* fetched(hrefs, { cacheCapacity: 1 })
      const [seen, capture] = yield* observed(fetched(hrefs, { cacheCapacity: 1 }))
      expect(seen).toEqual(plain)
      // A cache of one: b took a's place, so a is read again.
      expect(cacheOf(capture.recorder)).toEqual([
        "miss https://cdn.test/a.png",
        "miss https://cdn.test/b.png",
        "miss https://cdn.test/a.png",
        "hit https://cdn.test/a.png",
        `miss data:image/png (${data.length} characters)`
      ])
    }))

  it.effect("tell a redirect followed, by host and path", () =>
    Effect.gen(function*() {
      const moved = "https://cdn.test/moved.png?sig=secret"
      const answers = { [moved]: [{ status: 302, headers: { location: "https://mirror.test/dot.png?sig=other" } }] }
      const [seen, capture] = yield* observed(fetched([moved], {}, answers))
      expect(seen).toEqual(["image/png"])
      expect(Array.map(widesOf(capture, "assets/http/redirect"), (e) => e.fields)).toEqual([
        { from: "https://cdn.test/moved.png", to: "https://mirror.test/dot.png", status: 302, hop: 1 }
      ])
    }))

  it.effect("tell each try again as it starts: which, the wait the schedule chose, and what the try before came to", () =>
    Effect.gen(function*() {
      const asked = yield* Deferred.make<void>()
      const busy = "https://cdn.test/busy.png?sig=secret"
      const answers = { [busy]: [{ status: 503 }, { status: 200, body: DOT }] }
      const fiber = yield* Effect.forkChild(
        observed(fetched([busy], { retry: Schedule.spaced("100 millis") }, answers, asked))
      )
      yield* Deferred.await(asked)
      yield* TestClock.adjust("100 millis")
      const [seen, capture] = yield* Fiber.join(fiber)
      expect(seen).toEqual(["image/png"])
      expect(Array.map(widesOf(capture, "assets/http/retry"), (e) => e.fields)).toEqual([
        { url: "https://cdn.test/busy.png", attempt: 1, delayMs: 100, after: "status 503" }
      ])
    }))

  it.effect("tell a try again's wait by the monotonic clock, the wall clock set back while it waits", () =>
    Effect.gen(function*() {
      const asked = yield* Deferred.make<void>()
      const busy = "https://cdn.test/busy.png"
      const answers = { [busy]: [{ status: 503 }, { status: 200, body: DOT }] }
      const fiber = yield* Effect.forkChild(
        observed(fetched([busy], { retry: Schedule.spaced("100 millis") }, answers, asked))
      )
      yield* Deferred.await(asked)
      // The wall clock set back a second: the wait ends once it reaches the try's time again, 1100 ms on.
      yield* TestClock.setTime(-1000)
      yield* TestClock.adjust("1100 millis")
      const [seen, capture] = yield* Fiber.join(fiber)
      expect(seen).toEqual(["image/png"])
      expect(Array.map(widesOf(capture, "assets/http/retry"), (e) => e.fields["delayMs"])).toEqual([1100])
    }))
})

/** A frame of a 2 by 2 video. */
const frame = (index: number): Frames.Frame => ({
  index,
  timeMs: index * 100,
  width: 2,
  height: 2,
  data: new Uint8Array(16),
  repeat: false,
  release: Effect.void
})

describe("Video, observed", () => {
  const options: Video.EncodeOptions = { format: "mp4", fps: 10, width: 2, height: 2, out: "unused.mp4" }

  it.effect("tells each video on its span, with what the encoder wrote", () =>
    Effect.gen(function*() {
      const encoder = Layer.succeed(
        Video.Encoder,
        Video.Encoder.of({
          encode: (frames, o) =>
            Effect.map(Stream.runCount(frames), (n) => ({
              out: o.out,
              frames: n,
              bytes: 64 * n,
              durationMs: Video.durationOf(n, o.fps)
            }))
        })
      )
      const [report, capture] = yield* observed(
        Stream.make(frame(0), frame(1)).pipe(Video.encode(options), Effect.provide(encoder))
      )
      expect(report.frames).toBe(2)
      expect(Array.map(spansOf(capture, "Video/encode"), (s) => [s.ok, s.attrs])).toEqual([[true, {
        format: "mp4",
        out: "unused.mp4",
        fps: 10,
        width: 2,
        height: 2,
        frames: 2,
        bytes: 128,
        durationMs: 200
      }]])
    }))

  it.effect("tells each try of a plan of ffmpegs, the first not there and the next writing the video", () =>
    Effect.gen(function*() {
      const spawned: Array<Spawned> = []
      const fake = yield* ffmpeg(spawned)
      const spawner = ChildProcessSpawner.make((command) =>
        ChildProcess.isStandardCommand(command) && command.command === "no-ffmpeg"
          ? Effect.fail(PlatformError.systemError({ _tag: "NotFound", module: "ChildProcess", method: "spawn" }))
          : fake.spawn(command)
      )
      const out = (yield* folder("effect-diagram-observe-video-")).at("out.mp4")
      const [report, capture] = yield* observed(
        Stream.make(frame(0), frame(1)).pipe(
          Video.encode({ ...options, out }),
          Effect.provide(Video.layerFfmpegFirst(["no-ffmpeg", "ffmpeg"])),
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner)
        )
      )
      expect(report.frames).toBe(2)
      // Each try a span inside the video's own, which ends last.
      const tries = spansOf(capture, "Video/encode")
      expect(Array.map(tries, (s) => [s.ok, s.attrs["executable"], s.attrs["frames"]])).toEqual([
        [false, "no-ffmpeg", undefined],
        [true, "ffmpeg", 2],
        [true, undefined, 2]
      ])
      expect(Array.map(tries, (s) => s.parent)).toEqual([tries[2]?.id, tries[2]?.id, undefined])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(BunFileSystem.layer, Path.layer))))
})
