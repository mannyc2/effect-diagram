/**
 * The worker pool's hold on its workers, over `effect/rpc` and `effect/workers`: a frame cut short leaves its worker
 * to the next frame, whose answer is its own; a worker that fails as a thread, while it draws or between frames, is
 * replaced; and no buffer a caller still holds is taken from it. The workers are the test's own (`fakeWorkers.ts`),
 * over channels that cross as a thread's do (`MessageChannel`, which detaches what is handed over). And what a trace
 * shows of a frame handed to a worker: a span of the worker's part, linked to the caller's.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Observe from "effect-diagram/Observe"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as Tracer from "effect/Tracer"
import { poolSession } from "../../render/src/internal/render/pool.ts"
import { PngError } from "../../render/src/internal/render/rasterizer.ts"
import { type Ask, type Fake, fakeWorkers, SETUP } from "./fakeWorkers.ts"

/**
 * Workers that draw each frame 1 by 1, its first byte its SVG's length, into the buffer handed over when there is one.
 * A frame of `hang` says it was asked (`hung`) and answers 99 once `late` is done, cut short or not; one of `crash`
 * fails its worker as a thread.
 */
const workers = (hung?: Deferred.Deferred<void>, late?: Deferred.Deferred<void>) =>
  fakeWorkers({
    draw: ({ svg, target }: Ask, fake: Fake) => {
      if (svg === "hang") {
        return Effect.uninterruptible(Effect.gen(function*() {
          if (hung !== undefined) yield* Deferred.succeed(hung, undefined)
          if (late !== undefined) yield* Deferred.await(late)
          return { data: new Uint8Array([99]), width: 9, height: 9 }
        }))
      }
      if (svg === "crash") {
        fake.break("the thread died")
        return Effect.never
      }
      const data = target ?? new Uint8Array(4)
      data[0] = svg.length
      return Effect.succeed({ data, width: 1, height: 1, filled: target !== undefined })
    }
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
      expect(failed).toBeInstanceOf(PngError)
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
        expect(w.setup?.fonts).toEqual([new Uint8Array(8).fill(7)])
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

  for (const mask of [Observe.NONE, Observe.FIBER]) {
    it.effect(`links a worker's span to the frame's caller, ${mask === Observe.NONE ? "with no sink" : "told to one"}`, () => {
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
          // Outside a span, or in one the tracer made off, none is made.
          yield* session.render("plain")
          yield* Effect.withTracerEnabled(frame("off"), false)
        })).pipe(Effect.provide(workers(hung).layer))
        const linked = Array.map(
          Array.filter(spans, (s) => s.name === "effect-diagram/Png/worker"),
          (w) =>
            Array.map(
              w.links,
              ({ attributes, span }) =>
                `${Option.getOrUndefined(Array.findFirst(spans, (s) => s.spanId === span.spanId))?.name} ${
                  globalThis.String(attributes["ed.link"])
                }`
            )
        )
        expect(Array.flatten(linked).sort()).toEqual([
          "caller/a render.worker",
          "caller/b render.worker",
          "caller/crash render.worker",
          "caller/hang render.worker"
        ])
        // Each ended, the one cut short too, and is an arrow in a Perfetto trace.
        const bundle = (yield* Observe.Captures).bundle()
        const arrows = Array.filter(
          Observe.toPerfetto(bundle).traceEvents,
          (e) => e.cat === "render.worker" && e.ph === "s"
        )
        expect(arrows).toHaveLength(4)
      }).pipe(Effect.provide(Observe.layerCapture({ service: "test", mask })), Effect.withTracer(tracer))
    })
  }
})
