/**
 * The worker pool's hold on its workers, over `effect/rpc` and `effect/workers`: a frame cut short leaves its worker
 * to the next frame, whose answer is its own; a worker that fails as a thread, while it draws or between frames, is
 * replaced; and no buffer a caller still holds is taken from it. The workers are the test's own (`fakeWorkers.ts`),
 * over channels that cross as a thread's do (`MessageChannel`, which detaches what is handed over). And what a trace
 * shows of a frame handed to a worker: a span of the worker's part, inside the caller's.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Png from "@effect-diagram/render/Png"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as Tracer from "effect/Tracer"
import { type Ask, type Fake, fakeWorkers } from "./fakeWorkers.ts"
import { packageFiles } from "./packageFiles.ts"

/**
 * Workers that draw each frame 1 by 1, its first byte its SVG's length, into the buffer handed over when there is one.
 * A frame of `hang` says it was asked (`hung`) and answers 99 once `late` is done, cut short or not; one of `crash`
 * fails its worker as a thread; one of `stuck` says it was asked, and is never done.
 */
const workers = (hung?: Deferred.Deferred<void>, late?: Deferred.Deferred<void>) =>
  fakeWorkers(
    ({ svg, target }: Ask, fake: Fake) => {
      if (svg === "hang") {
        return Effect.uninterruptible(Effect.gen(function*() {
          if (hung !== undefined) yield* Deferred.succeed(hung, undefined)
          if (late !== undefined) yield* Deferred.await(late)
          return { data: new Uint8Array([99]), width: 9, height: 9 }
        }))
      }
      if (svg === "stuck") {
        return Effect.andThen(hung === undefined ? Effect.void : Deferred.succeed(hung, undefined), Effect.never)
      }
      if (svg === "crash") {
        fake.break("the thread died")
        return Effect.never
      }
      const data = target ?? new Uint8Array(4)
      data[0] = svg.length
      return Effect.succeed({ data, width: 1, height: 1, filled: target !== undefined })
    }
  )

const SETUP: Png.SessionOptions = { scale: 1, format: "rgba" }

/** A session of a pool of `size` workers, those of the program, open while the scope is. */
const poolSession = Effect.fnUntraced(function*(size: number | undefined, options: Png.SessionOptions) {
  const built = yield* Layer.build(Png.layerWasmPool({ size }).pipe(Layer.provide(packageFiles().layer)))
  const open = Context.get(built, Png.Rasterizer).session
  return yield* open === undefined ? Effect.die("the pool opens no sessions") : open(options)
})

describe("The worker pool", () => {
  it.effect("draws frames on its workers, each started once, however many frames it draws", () => {
    const { layer, made } = workers()
    return Effect.scoped(Effect.gen(function*() {
      const session = yield* poolSession(2, SETUP)
      const drawn = yield* Effect.forEach(Array.range(1, 40), (n) => session.render(String.repeat("x", n)), {
        concurrency: 4
      })
      expect(Array.map(drawn, (f) => f.data[0])).toEqual(Array.range(1, 40))
      expect(made).toHaveLength(2)
    })).pipe(Effect.provide(layer))
  })

  it.effect("leaves a worker cut short to the next frame, whose answer is its own", () => {
    return Effect.gen(function*() {
      const hung = yield* Deferred.make<void>()
      const late = yield* Deferred.make<void>()
      const { layer, made } = workers(hung, late)
      yield* Effect.scoped(Effect.gen(function*() {
        const session = yield* poolSession(1, SETUP)
        const cut = yield* Effect.forkChild(session.render("hang"))
        yield* Deferred.await(hung)
        yield* Fiber.interrupt(cut)
        const next = yield* Effect.forkChild(session.render("next!"), { startImmediately: true })
        // The cut frame's answer comes after all, to a request no one waits for.
        yield* Deferred.succeed(late, undefined)
        const frame = yield* Fiber.join(next)
        expect([frame.width, frame.data[0]]).toEqual([1, 5])
        yield* Effect.forEach(Array.range(1, 5), () => session.render("more"), { concurrency: 3 })
        expect(Array.map(made, (w) => w.terminated)).toEqual([false])
      })).pipe(Effect.provide(layer))
      expect(Array.map(made, (w) => w.terminated)).toEqual([true])
    })
  })

  it.effect("fails the frame a worker dies on, and replaces the worker", () => {
    const { layer, made } = workers()
    return Effect.scoped(Effect.gen(function*() {
      const session = yield* poolSession(1, SETUP)
      const failed = yield* Effect.flip(session.render("crash"))
      expect(failed).toBeInstanceOf(Png.PngError)
      expect(failed.reason).toContain("the thread died")
      expect((yield* session.render("after")).data[0]).toBe(5)
      expect(Array.map(made, (w) => w.terminated)).toEqual([true, false])
    })).pipe(Effect.provide(layer))
  })

  it.effect("draws on another worker when one failed between frames", () => {
    const { layer, made } = workers()
    return Effect.scoped(Effect.gen(function*() {
      const session = yield* poolSession(1, SETUP)
      yield* session.render("first")
      made[0]?.break("the thread died")
      expect((yield* session.render("second")).data[0]).toBe(6)
      expect(Array.map(made, (w) => w.terminated)).toEqual([true, false])
    })).pipe(Effect.provide(layer))
  })

  it.effect("sets each worker up with its own copy of the fonts' bytes alone, the session's kept", () => {
    const { layer, made } = workers()
    return Effect.scoped(Effect.gen(function*() {
      // A face as a view into a larger buffer, as a file read into a shared one is.
      const face = new Uint8Array(1024).fill(7).subarray(100, 108)
      const session = yield* poolSession(3, { ...SETUP, fonts: [face] })
      yield* Effect.forEach(Array.range(1, 6), () => session.render("x"), { concurrency: 3 })
      expect(face.byteLength).toBe(8)
      expect(made).toHaveLength(3)
      for (const w of made) {
        // The face, then the default one in its three weights.
        expect(w.setup?.fonts).toHaveLength(4)
        expect(w.setup?.fonts[0]).toEqual(new Uint8Array(8).fill(7))
        expect(w.setup?.fonts[0]?.buffer.byteLength).toBe(8)
        expect(w.setup?.wasm).toBeInstanceOf(WebAssembly.Module)
      }
    })).pipe(Effect.provide(layer))
  })

  it.effect("takes a whole buffer over, and leaves a view into a larger one with its caller", () => {
    const { layer } = workers()
    return Effect.scoped(Effect.gen(function*() {
      const session = yield* poolSession(1, SETUP)
      const whole = new Uint8Array(4)
      expect((yield* session.render("abc", undefined, whole)).filled).toBe(true)
      expect(whole.byteLength).toBe(0)
      const shared = new Uint8Array(16).fill(9)
      const frame = yield* session.render("abc", undefined, shared.subarray(4, 8))
      expect([frame.data[0], frame.filled]).toEqual([3, false])
      expect(shared).toEqual(new Uint8Array(16).fill(9))
    })).pipe(Effect.provide(layer))
  })

  it.effect("sets each worker up with the session's pictures, scale and format, and counts its workers from 0", () => {
    const { layer, made } = workers()
    return Effect.scoped(Effect.gen(function*() {
      const cat = new Uint8Array([1, 2, 3])
      const images = new Map([["https://a.invalid/cat", cat]])
      const session = yield* poolSession(2, { scale: 1.5, format: "png", images })
      yield* Effect.forEach(["a", "b"], (svg) => session.render(svg), { concurrency: 2 })
      expect(cat.byteLength).toBe(3)
      expect(Array.map(made, (w) => [w.id, w.setup?.scale, w.setup?.format, w.setup?.images])).toEqual([
        [0, 1.5, "png", [["https://a.invalid/cat", cat]]],
        [1, 1.5, "png", [["https://a.invalid/cat", cat]]]
      ])
    })).pipe(Effect.provide(layer))
  })

  it.effect("hands a worker the pictures of one frame, which its caller keeps", () => {
    const asked: Array<Ask["images"]> = []
    const { layer } = fakeWorkers((ask) =>
      Effect.sync(() => {
        asked.push(ask.images)
        return { data: new Uint8Array(4), width: 1, height: 1 }
      })
    )
    return Effect.scoped(Effect.gen(function*() {
      const session = yield* poolSession(1, SETUP)
      const own = new Map([["https://a.invalid/dog", new Uint8Array([4, 5])]])
      yield* session.render("a", own)
      yield* session.render("b")
      expect(own.get("https://a.invalid/dog")).toEqual(new Uint8Array([4, 5]))
      expect(asked).toEqual([own, undefined])
    })).pipe(Effect.provide(layer))
  })
})

describe("The worker pool's size and spans", () => {
  it.effect("gives a frame to a worker that is free while another is at work", () =>
    Effect.gen(function*() {
      const hung = yield* Deferred.make<void>()
      const { layer, made } = workers(hung)
      yield* Effect.scoped(Effect.gen(function*() {
        const session = yield* poolSession(2, SETUP)
        expect(session.concurrency).toBe(2)
        yield* Effect.forkScoped(session.render("stuck"))
        yield* Deferred.await(hung)
        const drawn = yield* Effect.forEach(Array.range(1, 5), (n) => session.render(String.repeat("x", n)), {
          concurrency: 1
        })
        expect(Array.map(drawn, (f) => f.data[0])).toEqual([1, 2, 3, 4, 5])
        expect(made).toHaveLength(2)
      })).pipe(Effect.provide(layer))
      // Both end with the session, the one still at work too.
      expect(Array.map(made, (w) => w.terminated)).toEqual([true, true])
    }))

  it.effect("ends its workers when the session is interrupted", () =>
    Effect.gen(function*() {
      const hung = yield* Deferred.make<void>()
      const { layer, made } = workers(hung)
      const drawing = yield* Effect.forkChild(
        Effect.scoped(Effect.flatMap(poolSession(2, SETUP), (session) => session.render("stuck"))).pipe(
          Effect.provide(layer)
        )
      )
      yield* Deferred.await(hung)
      yield* Fiber.interrupt(drawing)
      expect(Array.map(made, (w) => w.terminated)).toEqual([true, true])
    }))

  it.effect("keeps a worker that says why it could not draw a frame", () => {
    const { layer, made } = fakeWorkers(({ svg }) =>
      svg === "bad"
        ? Effect.fail(new Png.PngError({ reason: "no such element" }))
        : Effect.succeed({ data: new Uint8Array([7]), width: 1, height: 1 })
    )
    return Effect.scoped(Effect.gen(function*() {
      const session = yield* poolSession(1, SETUP)
      const why = yield* Effect.flip(session.render("bad"))
      expect(why).toBeInstanceOf(Png.PngError)
      expect(why.message).toBe("no such element")
      expect((yield* session.render("good")).data[0]).toBe(7)
      expect(Array.map(made, (w) => w.terminated)).toEqual([false])
    })).pipe(Effect.provide(layer))
  })

  it.effect.each([[2.9, 2], [0, 1], [-4, 1], [1, 1]] as const)(
    "has whole workers, one at least: asked for %d, it has %d",
    ([size, expected]) =>
      Effect.scoped(Effect.gen(function*() {
        expect((yield* poolSession(size, SETUP)).concurrency).toBe(expected)
      })).pipe(Effect.provide(workers().layer))
  )

  it.effect("has a worker for each core but one unless told", () =>
    Effect.scoped(Effect.gen(function*() {
      const cores = navigator.hardwareConcurrency
      expect((yield* poolSession(undefined, SETUP)).concurrency).toBe(Math.max(1, cores - 1))
    })).pipe(Effect.provide(workers().layer)))

  it.effect("tells on a frame's span what was copied to its worker and what was handed over", () => {
    const spans: Array<Tracer.Span> = []
    const tracer = Tracer.make({
      span: (options) => {
        const span = Tracer.nativeTracer.span(options)
        spans.push(span)
        return span
      }
    })
    return Effect.scoped(Effect.gen(function*() {
      const session = yield* poolSession(1, SETUP)
      yield* session.render("abc", new Map([["x", new Uint8Array(20)], ["y", new Uint8Array(5)]]), new Uint8Array(4))
      yield* session.render("abcde")
      const told = Array.flatMap(spans, (s) =>
        s.name === "effect-diagram/Png/worker"
          ? [Array.map(["pool", "used", "idle", "pending", "waitMs", "cloned", "handed"], (k) => s.attributes.get(k))]
          : [])
      // The SVG's characters and the pictures' 25 bytes.
      expect(told).toEqual([
        ["render/workers", 1, 0, 0, 0, 28, 4],
        ["render/workers", 1, 0, 0, 0, 5, 0]
      ])
    })).pipe(Effect.provide(workers().layer), Effect.withTracer(tracer))
  })

  for (const mask of [Observe.NONE, Observe.FIBER]) {
    it.effect(`makes a worker's span a child of the frame's caller, ${mask === Observe.NONE ? "with no sink" : "told to one"}`, () => {
      const spans: Array<Tracer.Span> = []
      const tracer = Tracer.make({
        span: (options) => {
          const span = Tracer.nativeTracer.span(options)
          spans.push(span)
          return span
        }
      })
      return Effect.gen(function*() {
        const hung = yield* Deferred.make<void>()
        yield* Effect.scoped(Effect.gen(function*() {
          const session = yield* poolSession(2, SETUP)
          const frame = (svg: string) => Effect.exit(Effect.withSpan(session.render(svg), `caller/${svg}`))
          yield* Effect.forEach(["a", "b", "crash"], frame, { concurrency: 3 })
          const cut = yield* Effect.forkChild(frame("hang"))
          yield* Deferred.await(hung)
          yield* Fiber.interrupt(cut)
          // In a span the tracer made off, none is made.
          yield* Effect.withTracerEnabled(frame("off"), false)
        })).pipe(Effect.provide(workers(hung).layer))
        const drawn = Array.filter(spans, (s) => s.name === "effect-diagram/Png/worker")
        const callers = Array.map(
          drawn,
          (w) =>
            Option.getOrUndefined(Array.findFirst(spans, (s) => s.spanId === Option.getOrUndefined(w.parent)?.spanId))
              ?.name
        )
        expect(new Set(callers)).toEqual(new Set(["caller/a", "caller/b", "caller/crash", "caller/hang"]))
        // Each ended, the one cut short too.
        expect(Array.map(drawn, (w) => w.status._tag)).toEqual(["Ended", "Ended", "Ended", "Ended"])
      }).pipe(Effect.provide(Observe.layerCapture({ service: "test", mask })), Effect.withTracer(tracer))
    })
  }
})
