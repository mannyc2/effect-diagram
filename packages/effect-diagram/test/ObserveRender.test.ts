/**
 * What drawing tells a sink (lane L4): each PNG, each stream of frames and each video as one wide event; the worker
 * pool's leases, setups, invalidations and the bytes its frames hand over or copy, as pool samples; the assets'
 * cache as hits, misses, stores and evictions, keyed by addresses with nothing secret in them; and the web's retries
 * and redirects. Each runs for real (resvg in WASM, a pool of workers that speak the workers' protocol, a web of the
 * test's own, a fake ffmpeg), and draws the same with a sink as without.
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
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Fiber from "effect/Fiber"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as Predicate from "effect/Predicate"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { poolSession, type Thread } from "../../render/src/internal/render/pool.ts"
import { ffmpeg, folder, type Spawned } from "./cliHost.ts"
import { rasterizer } from "./host.ts"

/** A 1×1 PNG. */
const DOT = Result.getOrThrow(
  Base64.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=")
)

const recorder = () => Observe.make({ mask: Observe.ALL, capacity: 100_000 })

/** The wide events of `unit` a recorder kept, in order. */
const widesOf = (r: Observe.FlightRecorder, unit: string) =>
  Array.flatMap(r.snapshot(), (e) => (e.event._tag === "WideEvent" && e.event.unit === unit ? [e.event] : []))

/** The cache operations a recorder kept, as `op key`. */
const cacheOf = (r: Observe.FlightRecorder) =>
  Array.flatMap(
    r.snapshot(),
    (e) => (e.event._tag === "CacheOp" && e.event.cache === "render/assets" ? [`${e.event.op} ${e.event.key}`] : [])
  )

/** The pool samples a recorder kept. */
const samplesOf = (r: Observe.FlightRecorder) =>
  Array.flatMap(r.snapshot(), (e) => (e.event._tag === "PoolSample" ? [e.event] : []))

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
  it.effect("tell each PNG as one wide event, its bytes the same with a sink as without", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const plain = yield* Png.write(card(), { scale: 1 })
      const seen = yield* Png.write(card(), { scale: 1 }).pipe(Observe.withSink(r))
      expect(seen).toEqual(plain)
      const [png, ...more] = widesOf(r, "png")
      expect(more).toEqual([])
      expect(png?.ok).toBe(true)
      expect(png?.ms).toBeGreaterThanOrEqual(0)
      expect(png?.fields).toMatchObject({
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
      expect(png?.fields["svgChars"]).toBeGreaterThan(0)
      // A PNG that is not drawn is told as such, with no bytes.
      yield* Effect.flip(Png.write(card(), { scale: 0 })).pipe(Observe.withSink(r))
      const failed = widesOf(r, "png")[1]
      expect(failed?.ok).toBe(false)
      expect(failed?.fields["bytes"]).toBeUndefined()
    }))

  it.effect("tell a picture read once and kept: a miss and its store, then a hit, keyed with no query", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const scene = card([picture])
      const twice = Effect.gen(function*() {
        const first = yield* Png.write(scene, { scale: 1 })
        const second = yield* Png.write(scene, { scale: 1 })
        return [first, second] as const
      }).pipe(Effect.provide(Assets.layerMemory({ [PICTURE]: DOT })))
      const plain = yield* twice
      const seen = yield* twice.pipe(Observe.withSink(r))
      expect(seen).toEqual(plain)
      expect(cacheOf(r)).toEqual([
        "miss https://pictures.invalid/dot.png",
        "store https://pictures.invalid/dot.png",
        "hit https://pictures.invalid/dot.png"
      ])
      const stored = Array.findFirst(r.snapshot(), (e) => e.event._tag === "CacheOp" && e.event.op === "store")
      expect(stored.pipe(Result.fromOption(() => "none"), Result.map((e) => e.event))).toEqual(
        Result.succeed({
          _tag: "CacheOp",
          cache: "render/assets",
          op: "store",
          key: "https://pictures.invalid/dot.png",
          size: DOT.length
        })
      )
      expect(Array.map(widesOf(r, "png"), (e) => e.fields["pictures"])).toEqual([1, 1])
    }))

  it.effect("tell a stream of frames as one wide event once it ends, its frames the same with a sink as without", () =>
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
      const r = yield* recorder()
      const seen = yield* run.pipe(Observe.withSink(r))
      expect(seen).toEqual(plain)
      const repeats = Array.filter(seen, ([repeat]) => repeat).length
      expect(repeats).toBeGreaterThan(0)
      const [batch, ...more] = widesOf(r, "frames/batch")
      expect(more).toEqual([])
      expect(batch?.ok).toBe(true)
      expect(batch?.fields).toMatchObject({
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
      const fields = batch?.fields ?? {}
      expect(Number(fields["allocatedBytes"]) + Number(fields["refilledBytes"])).toBe(
        (seen.length - repeats) * 200 * 100 * 4
      )
    }))

  it.effect("tell a stream stopped early, with the frames it drew", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const timeline: Frames.Seekable = { durationMs: 1000, sample: () => card() }
      const taken = yield* Frames.stream(timeline, { fps: 10 }).pipe(
        Stream.take(1),
        Stream.runCollect,
        Observe.withSink(r)
      )
      expect(taken).toHaveLength(1)
      const [batch] = widesOf(r, "frames/batch")
      expect(batch?.fields["frames"]).toBe(11)
      expect(Number(batch?.fields["drawn"])).toBeGreaterThanOrEqual(1)
    }))

  it.effect("tell a stream whose setup fails as a wide event that did not end well, with what it was asked", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const timeline: Frames.Seekable = { durationMs: 1000, sample: () => card() }
      const failed = yield* Effect.flip(Stream.runCollect(Frames.stream(timeline, { fps: 10, scale: 0 }))).pipe(
        Observe.withSink(r)
      )
      expect(failed._tag).toBe("PngError")
      expect(Array.map(widesOf(r, "frames/batch"), (e) => [e.ok, e.fields])).toEqual([[false, {
        stage: "setup",
        frames: 11,
        fps: 10,
        scale: 0,
        format: "rgba",
        reuse: "moving"
      }]])
    }))

  it.effect("tell a PNG and a stream of frames by the monotonic clock, the wall clock set back as they draw", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      // Each drawing takes 5 ms, and the wall clock is set back a second as it ends.
      const slow = Png.Rasterizer.of({
        engine: "slow",
        rasterize: () => Effect.as(Effect.andThen(TestClock.adjust("5 millis"), TestClock.setTime(-1000)), DOT)
      })
      const timeline: Frames.Seekable = { durationMs: 0, sample: () => card() }
      yield* Effect.gen(function*() {
        yield* Png.write(card(), { scale: 1 })
        yield* Stream.runCollect(Frames.stream(timeline, { format: "png" }))
      }).pipe(Effect.provideService(Png.Rasterizer, slow), Observe.withSink(r))
      expect(Array.map(widesOf(r, "png"), (e) => e.ms)).toEqual([5])
      expect(Array.map(widesOf(r, "frames/batch"), (e) => [e.ms, e.fields["drawn"]])).toEqual([[5, 1]])
    }))
})

/** What a fake worker is asked: to set up, or to draw (a frame's SVG, and the buffer it is handed to fill). */
const isRender = (m: unknown): m is { readonly svg: string; readonly target?: Uint8Array | undefined } =>
  Predicate.hasProperty(m, "_tag") && m._tag === "Render" && Predicate.hasProperty(m, "svg") &&
  Predicate.isString(m.svg)

/**
 * Workers that speak the pool's protocol, answering on a later turn as a thread does: set up, then each frame 2 by 2
 * pixels filled with its SVG's length, into the buffer it was handed when there is one. Frames are answered once
 * `together` of them are being drawn, so a pool of that many is seen with every worker busy. A frame of `hang` is
 * never answered (`hung` says it was asked). Counts the workers spawned and terminated.
 */
const workers = (hung: Deferred.Deferred<void>, together: number) => {
  const made = { spawned: 0, terminated: 0 }
  const drawing: Array<() => void> = []
  const spawn = (): Thread => {
    made.spawned++
    const ear: { said: ((data: unknown) => void) | undefined } = { said: undefined }
    const draw = (m: { readonly svg: string; readonly target?: Uint8Array | undefined }) => {
      if (m.svg === "hang") return Deferred.doneUnsafe(hung, Effect.void)
      const data = m.target ?? new Uint8Array(16)
      data.fill(m.svg.length % 256)
      drawing.push(() => ear.said?.({ _tag: "Done", data, width: 2, height: 2, filled: m.target !== undefined }))
      if (drawing.length < together) return
      for (const answer of drawing.splice(0)) answer()
    }
    return {
      post: (message) => queueMicrotask(() => (isRender(message) ? draw(message) : ear.said?.({ _tag: "Ready" }))),
      listen: (onMessage) => {
        ear.said = onMessage
      },
      terminate: () => {
        made.terminated++
      }
    }
  }
  return { made, spawn }
}

/** The smallest WebAssembly module, which a setup carries to each worker. */
const SETUP = {
  wasm: new WebAssembly.Module(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])),
  fonts: [],
  images: [],
  scale: 1,
  format: "rgba" as const
}

describe("The worker pool, observed", () => {
  /** Six frames through a pool of two, three at once, each handed a buffer of 16 bytes and a picture of 4. */
  const six = (spawn: () => Thread) =>
    Effect.scoped(Effect.gen(function*() {
      const session = yield* poolSession(spawn, 2, SETUP)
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

  it.effect("tells each lease, its wait and the pool's counts, the bytes handed over and copied, and each setup", () =>
    Effect.gen(function*() {
      const hung = yield* Deferred.make<void>()
      const plain = yield* six(workers(hung, 2).spawn)
      const r = yield* recorder()
      const { made, spawn } = workers(hung, 2)
      const seen = yield* six(spawn).pipe(Observe.withSink(r))
      expect(seen).toEqual(plain)
      const samples = samplesOf(r)
      const ops = (op: string) => Array.filter(samples, (s) => s.op === op)
      expect(Array.every(samples, (s) => s.pool === "render/workers" && s.max === 2)).toBe(true)
      // Two workers, each set up once, under the sink where the session opened.
      expect(made.spawned).toBe(2)
      expect(ops("setup")).toHaveLength(2)
      expect(Array.every(ops("setup"), (s) => (s.waitMs ?? -1) >= 0)).toBe(true)
      // One lease a frame: lent (at least the frame's worker in use, never more than the pool holds) and given back.
      expect(ops("acquire")).toHaveLength(6)
      expect(ops("release")).toHaveLength(6)
      for (const s of ops("acquire")) {
        expect(s.waitMs).toBeGreaterThanOrEqual(0)
        expect(s.used).toBeGreaterThanOrEqual(1)
        expect(s.idle + s.used).toBeLessThanOrEqual(2)
        expect(s.pending).toBeGreaterThanOrEqual(0)
      }
      // Two frames drawn at once: a lease saw both workers in use.
      expect(Array.some(ops("acquire"), (s) => s.used === 2)).toBe(true)
      // Handed over: the 16-byte buffer there and the frame's 16 bytes back. Copied: the SVG's characters and the picture.
      expect(Array.map(ops("transfer"), (s) => s.bytes)).toEqual(Array.replicate(16 + 16, 6))
      expect(Array.map(ops("clone"), (s) => s.bytes)).toEqual(Array.replicate("<svg>0</svg>".length + 4, 6))
      expect(made.terminated).toBe(2)
    }))

  it.effect("tells a worker invalidated when its frame is interrupted, and the worker set up in its place", () =>
    Effect.gen(function*() {
      const hung = yield* Deferred.make<void>()
      const r = yield* recorder()
      const { made, spawn } = workers(hung, 1)
      yield* Effect.scoped(Effect.gen(function*() {
        const session = yield* poolSession(spawn, 1, SETUP)
        const fiber = yield* Effect.forkChild(session.render("hang"))
        yield* Deferred.await(hung)
        yield* Fiber.interrupt(fiber)
        // The next frame is drawn by the worker set up in the interrupted one's place.
        const next = yield* session.render("<svg/>")
        expect(next.width).toBe(2)
      })).pipe(Observe.withSink(r))
      const ops = Array.map(samplesOf(r), (s) => s.op)
      expect(Array.filter(ops, (op) => op === "invalidate")).toHaveLength(1)
      expect(Array.filter(ops, (op) => op === "setup")).toHaveLength(2)
      expect(Array.filter(ops, (op) => op === "acquire")).toHaveLength(2)
      expect(Array.filter(ops, (op) => op === "release")).toHaveLength(2)
      expect([made.spawned, made.terminated]).toEqual([2, 2])
    }))

  it.effect("tells each setup of a thread that answers at once, before the pool is made", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      // A thread that answers as it is posted to: its first workers are set up while `Pool.make` runs.
      const spawn = (): Thread => {
        const ear: { said: ((data: unknown) => void) | undefined } = { said: undefined }
        return {
          post: (m) =>
            ear.said?.(
              isRender(m) ? { _tag: "Done", data: new Uint8Array(16), width: 2, height: 2 } : { _tag: "Ready" }
            ),
          listen: (onMessage) => {
            ear.said = onMessage
          },
          terminate: () => {}
        }
      }
      const frame = yield* Effect.scoped(Effect.flatMap(poolSession(spawn, 2, SETUP), (s) => s.render("<svg/>")))
        .pipe(Observe.withSink(r))
      expect(frame.width).toBe(2)
      const setups = Array.filter(samplesOf(r), (s) => s.op === "setup")
      expect(Array.map(setups, (s) => s.waitMs)).toEqual([0, 0])
    }))

  it.effect("tells the buffer a frame handed over when the worker answers it with a failure", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const spawn = (): Thread => {
        const ear: { said: ((data: unknown) => void) | undefined } = { said: undefined }
        return {
          post: (m) =>
            queueMicrotask(() =>
              ear.said?.(isRender(m) ? { _tag: "Failed", reason: "out of memory" } : { _tag: "Ready" })
            ),
          listen: (onMessage) => {
            ear.said = onMessage
          },
          terminate: () => {}
        }
      }
      const failed = yield* Effect.scoped(
        Effect.flatMap(
          poolSession(spawn, 1, SETUP),
          (s) => Effect.flip(s.render("<svg/>", undefined, new Uint8Array(16)))
        )
      ).pipe(Observe.withSink(r))
      expect(failed).toBe("out of memory")
      // The 16-byte buffer went to the worker with the request, and nothing came back.
      const ops = Array.map(samplesOf(r), (s) => [s.op, s.bytes] as const)
      expect(Array.filter(ops, ([op]) => op === "transfer" || op === "clone")).toEqual([
        ["clone", "<svg/>".length],
        ["transfer", 16]
      ])
    }))

  it.effect("tells a setup's wait by the monotonic clock, the wall clock set back while it waits", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const asked = yield* Deferred.make<void>()
      const ear: { said: ((data: unknown) => void) | undefined } = { said: undefined }
      const spawn = (): Thread => ({
        post: () => Deferred.doneUnsafe(asked, Effect.void),
        listen: (onMessage) => {
          ear.said = onMessage
        },
        terminate: () => {}
      })
      yield* Effect.scoped(Effect.gen(function*() {
        yield* poolSession(spawn, 1, SETUP)
        yield* Deferred.await(asked)
        // 5 ms pass while the worker sets up, and the wall clock is set back a second besides.
        yield* TestClock.adjust("5 millis")
        yield* TestClock.setTime(-1000)
        ear.said?.({ _tag: "Ready" })
      })).pipe(Observe.withSink(r))
      expect(Array.map(Array.filter(samplesOf(r), (s) => s.op === "setup"), (s) => s.waitMs)).toEqual([5])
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

/** What a recorder's cache operations say the cache holds once they end: each address stored and not dropped since. */
const toldHeld = (r: Observe.FlightRecorder): ReadonlyArray<string> => {
  const held = new Set<string>()
  for (const e of r.snapshot()) {
    if (e.event._tag !== "CacheOp" || e.event.key === undefined) continue
    if (e.event.op === "store") held.add(e.event.key)
    if (e.event.op === "evict") held.delete(e.event.key)
  }
  return [...held]
}

describe("Assets, observed", () => {
  it.effect("tell a read the cache dropped while it ran as never stored: what it tells is what it holds", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const again = yield* recorder()
      const hrefs = [
        "https://cdn.test/a.png",
        "javascript:1",
        "https://cdn.test/b.png",
        "javascript:2",
        "https://cdn.test/c.png"
      ]
      const { found, held } = yield* Effect.gen(function*() {
        // Five lookups at once into a cache of one: each that misses makes room by dropping the oldest, read or not.
        const found = yield* Assets.findAll(hrefs).pipe(Observe.withSink(r))
        const held = toldHeld(r)
        // Each address told as held is a hit when asked again (hits drop nothing, so asking changes no answer).
        const assets = yield* Assets.Assets
        yield* Effect.forEach(held, (href) => assets.resolve(href), { concurrency: 1 }).pipe(Observe.withSink(again))
        return { found, held }
      }).pipe(Effect.provide(Assets.layerHttp({ allow: () => true, cacheCapacity: 1 }).pipe(Layer.provide(web({})))))
      expect([found.pictures.size, found.missing.size]).toEqual([3, 2])
      expect(held.length).toBeLessThanOrEqual(1)
      expect(cacheOf(again)).toEqual(Array.map(held, (href) => `hit ${href}`))
    }))

  it.effect("tell the oldest address dropped to keep another, and a data URL by its kind and length", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const a = "https://cdn.test/a.png?sig=1"
      const b = "https://cdn.test/b.png#part"
      const data = `data:image/png;base64,${Base64.encode(DOT)}`
      const hrefs = [a, b, a, a, data]
      const plain = yield* fetched(hrefs, { cacheCapacity: 1 })
      const seen = yield* fetched(hrefs, { cacheCapacity: 1 }).pipe(Observe.withSink(r))
      expect(seen).toEqual(plain)
      const dot = `data:image/png (${data.length} characters)`
      expect(cacheOf(r)).toEqual([
        "miss https://cdn.test/a.png",
        "store https://cdn.test/a.png",
        "miss https://cdn.test/b.png",
        "evict https://cdn.test/a.png",
        "store https://cdn.test/b.png",
        "miss https://cdn.test/a.png",
        "evict https://cdn.test/b.png",
        "store https://cdn.test/a.png",
        "hit https://cdn.test/a.png",
        `miss ${dot}`,
        "evict https://cdn.test/a.png",
        `store ${dot}`
      ])
    }))

  it.effect("tell a redirect followed, by host and path", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const moved = "https://cdn.test/moved.png?sig=secret"
      const answers = { [moved]: [{ status: 302, headers: { location: "https://mirror.test/dot.png?sig=other" } }] }
      expect(yield* fetched([moved], {}, answers).pipe(Observe.withSink(r))).toEqual(["image/png"])
      expect(Array.map(widesOf(r, "assets/http/redirect"), (e) => e.fields)).toEqual([
        { from: "https://cdn.test/moved.png", to: "https://mirror.test/dot.png", status: 302, hop: 1 }
      ])
    }))

  it.effect("tell each try again as it starts: which, the wait the schedule chose, and what the try before came to", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const asked = yield* Deferred.make<void>()
      const busy = "https://cdn.test/busy.png?sig=secret"
      const answers = { [busy]: [{ status: 503 }, { status: 200, body: DOT }] }
      const fiber = yield* Effect.forkChild(
        fetched([busy], { retry: Schedule.spaced("100 millis") }, answers, asked).pipe(Observe.withSink(r))
      )
      yield* Deferred.await(asked)
      yield* TestClock.adjust("100 millis")
      expect(yield* Fiber.join(fiber)).toEqual(["image/png"])
      expect(Array.map(widesOf(r, "assets/http/retry"), (e) => e.fields)).toEqual([
        { url: "https://cdn.test/busy.png", attempt: 1, delayMs: 100, after: "status 503" }
      ])
    }))

  it.effect("tell a try again's wait by the monotonic clock, the wall clock set back while it waits", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      const asked = yield* Deferred.make<void>()
      const busy = "https://cdn.test/busy.png"
      const answers = { [busy]: [{ status: 503 }, { status: 200, body: DOT }] }
      const fiber = yield* Effect.forkChild(
        fetched([busy], { retry: Schedule.spaced("100 millis") }, answers, asked).pipe(Observe.withSink(r))
      )
      yield* Deferred.await(asked)
      // The wall clock set back a second: the wait ends once it reaches the try's time again, 1100 ms on.
      yield* TestClock.setTime(-1000)
      yield* TestClock.adjust("1100 millis")
      expect(yield* Fiber.join(fiber)).toEqual(["image/png"])
      expect(Array.map(widesOf(r, "assets/http/retry"), (e) => e.fields["delayMs"])).toEqual([1100])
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

  it.effect("tells a video's ms by the monotonic clock, the wall clock set back while it encodes", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
      // The encoder takes 5 ms, and the wall clock is set back a second as it ends.
      const encoder = Video.Encoder.of({
        encode: (frames, o) =>
          Effect.as(
            Effect.andThen(
              Stream.runDrain(frames),
              Effect.andThen(TestClock.adjust("5 millis"), TestClock.setTime(-1000))
            ),
            { out: o.out, frames: 1, bytes: 64, durationMs: 100 }
          )
      })
      yield* Stream.make(frame(0)).pipe(
        Video.encode(options),
        Effect.provideService(Video.Encoder, encoder),
        Observe.withSink(r)
      )
      expect(Array.map(widesOf(r, "video"), (e) => e.ms)).toEqual([5])
    }))

  it.effect("tells each video as one wide event, with what the encoder wrote", () =>
    Effect.gen(function*() {
      const r = yield* recorder()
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
      const report = yield* Stream.make(frame(0), frame(1)).pipe(
        Video.encode(options),
        Effect.provide(encoder),
        Observe.withSink(r)
      )
      expect(report.frames).toBe(2)
      expect(Array.map(widesOf(r, "video"), (e) => [e.ok, e.fields])).toEqual([[true, {
        format: "mp4",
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
      const r = yield* recorder()
      const spawned: Array<Spawned> = []
      const fake = yield* ffmpeg(spawned)
      const spawner = ChildProcessSpawner.make((command) =>
        command._tag === "StandardCommand" && command.command === "no-ffmpeg"
          ? Effect.fail(PlatformError.systemError({ _tag: "NotFound", module: "ChildProcess", method: "spawn" }))
          : fake.spawn(command)
      )
      const out = (yield* folder("effect-diagram-observe-video-")).at("out.mp4")
      const report = yield* Stream.make(frame(0), frame(1)).pipe(
        Video.encode({ ...options, out }),
        Effect.provide(Video.layerFfmpegFirst(["no-ffmpeg", "ffmpeg"])),
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Observe.withSink(r)
      )
      expect(report.frames).toBe(2)
      expect(Array.map(widesOf(r, "video/attempt"), (e) => [e.ok, e.fields])).toEqual([
        [false, { step: 0, executable: "no-ffmpeg", attempt: 1, stepAttempt: 1, outcome: "failure" }],
        [true, { step: 1, executable: "ffmpeg", attempt: 2, stepAttempt: 1, outcome: "success" }]
      ])
      // One video, told once: by `encode`, not by each try.
      expect(Array.map(widesOf(r, "video"), (e) => [e.ok, e.fields["frames"]])).toEqual([[true, 2]])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(BunFileSystem.layer, Path.layer))))
})
