/**
 * The worker pool's hold on its workers: each listened to once, a frame cut short or a worker that fails replaced
 * without an answer going to another frame, and no buffer a caller still holds taken from it. The workers are the
 * test's own, over messages that cross as a thread's do (`structuredClone`, which detaches what is handed over). And
 * what a trace shows of a frame handed to a worker: a span of the worker's part, linked to the caller's.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Observe from "effect-diagram/Observe"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as Tracer from "effect/Tracer"
import { poolSession, type Thread } from "../../render/src/internal/render/pool.ts"

/** A frame as a worker is asked for it. */
interface Render {
  readonly svg: string
  readonly target?: Uint8Array | undefined
}

const isRender = (m: unknown): m is Render =>
  Predicate.hasProperty(m, "_tag") && m._tag === "Render" && Predicate.hasProperty(m, "svg") &&
  Predicate.isString(m.svg)

const isSetup = (m: unknown): m is { readonly fonts: ReadonlyArray<Uint8Array> } =>
  Predicate.hasProperty(m, "_tag") && m._tag === "Setup"

/** The smallest WebAssembly module, which a setup carries to each worker. */
const SETUP = {
  wasm: new WebAssembly.Module(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])),
  fonts: [],
  images: [],
  scale: 1,
  format: "rgba" as const
}

/** A worker of the test's, as the test drives it. */
interface Fake {
  listens: number
  terminated: boolean
  fonts: ReadonlyArray<Uint8Array>
  say: (data: unknown) => void
  break: (reason: string) => void
}

/**
 * Workers that answer on a later turn: set up, then each frame 1 by 1, its first byte its SVG's length. A frame of
 * `hang` is never answered (`hung` says it was asked), and one of `crash` fails the thread.
 */
const fakes = (hung?: Deferred.Deferred<void>) => {
  const made: Array<Fake> = []
  const spawn = (): Thread => {
    const self: Fake = { listens: 0, terminated: false, fonts: [], say: () => {}, break: () => {} }
    made.push(self)
    const draw = (m: Render) => {
      if (m.svg === "hang") return hung === undefined ? undefined : Deferred.doneUnsafe(hung, Effect.void)
      if (m.svg === "crash") return self.break("the thread died")
      const data = m.target ?? new Uint8Array(4)
      data[0] = m.svg.length
      self.say({ _tag: "Done", data, width: 1, height: 1, filled: m.target !== undefined })
    }
    return {
      post: (message, transfer) => {
        // A module crosses threads, but this clone does not take one.
        const { wasm: _, ...rest } = { wasm: undefined, ...(message as object) }
        const crossed: unknown = structuredClone(rest, {
          transfer: Array.filter([...transfer], (t) => t instanceof ArrayBuffer)
        })
        queueMicrotask(() => {
          if (isRender(crossed)) return draw(crossed)
          if (isSetup(crossed)) self.fonts = crossed.fonts
          self.say({ _tag: "Ready" })
        })
      },
      listen: (onMessage, onError) => {
        self.listens++
        self.say = onMessage
        self.break = onError
      },
      terminate: () => {
        self.terminated = true
      }
    }
  }
  return { made, spawn }
}

describe("The worker pool", () => {
  it.effect("listens to each worker once, however many frames it draws", () =>
    Effect.scoped(Effect.gen(function*() {
      const { made, spawn } = fakes()
      const session = yield* poolSession(spawn, 2, SETUP)
      const drawn = yield* Effect.forEach(Array.range(1, 40), (n) => session.render(String.repeat("x", n)), {
        concurrency: 4
      })
      expect(Array.map(drawn, (f) => f.data[0])).toEqual(Array.range(1, 40))
      expect(Array.map(made, (w) => w.listens)).toEqual([1, 1])
    })))

  it.effect("replaces a worker cut short, and its late answer reaches no other frame", () =>
    Effect.scoped(Effect.gen(function*() {
      const hung = yield* Deferred.make<void>()
      const { made, spawn } = fakes(hung)
      const session = yield* poolSession(spawn, 1, SETUP)
      const cut = yield* Effect.forkChild(session.render("hang"))
      yield* Deferred.await(hung)
      yield* Fiber.interrupt(cut)
      expect(made[0]?.terminated).toBe(true)
      const next = yield* Effect.forkChild(session.render("next!"), { startImmediately: true })
      made[0]?.say({ _tag: "Done", data: new Uint8Array([99]), width: 9, height: 9 })
      const frame = yield* Fiber.join(next)
      expect([frame.width, frame.data[0]]).toEqual([1, 5])
      // The pool is whole again: a run of frames on the one worker that took its place.
      yield* Effect.forEach(Array.range(1, 5), () => session.render("more"), { concurrency: 3 })
      expect(Array.map(made, (w) => w.terminated)).toEqual([true, false])
    })))

  it.effect("fails the frame a worker dies on, and replaces the worker", () =>
    Effect.scoped(Effect.gen(function*() {
      const { made, spawn } = fakes()
      const session = yield* poolSession(spawn, 1, SETUP)
      expect(yield* Effect.flip(session.render("crash"))).toBe("the thread died")
      expect((yield* session.render("after")).data[0]).toBe(5)
      expect(Array.map(made, (w) => w.terminated)).toEqual([true, false])
    })))

  it.effect("draws on another worker when one failed between frames", () =>
    Effect.scoped(Effect.gen(function*() {
      const { made, spawn } = fakes()
      const session = yield* poolSession(spawn, 1, SETUP)
      yield* session.render("first")
      made[0]?.break("the thread died")
      expect((yield* session.render("second")).data[0]).toBe(6)
      expect(Array.map(made, (w) => w.terminated)).toEqual([true, false])
    })))

  it.effect("sets each worker up with its own copy of the fonts' bytes alone, the session's kept", () =>
    Effect.scoped(Effect.gen(function*() {
      const { made, spawn } = fakes()
      // A face as a view into a larger buffer, as a file read into a shared one is.
      const face = new Uint8Array(1024).fill(7).subarray(100, 108)
      const session = yield* poolSession(spawn, 3, { ...SETUP, fonts: [face] })
      yield* Effect.forEach(Array.range(1, 6), () => session.render("x"), { concurrency: 3 })
      expect(face.byteLength).toBe(8)
      expect(made).toHaveLength(3)
      for (const w of made) {
        expect(w.fonts).toEqual([new Uint8Array(8).fill(7)])
        expect(w.fonts[0]?.buffer.byteLength).toBe(8)
      }
    })))

  it.effect("takes a whole buffer over, and leaves a view into a larger one with its caller", () =>
    Effect.scoped(Effect.gen(function*() {
      const { spawn } = fakes()
      const session = yield* poolSession(spawn, 1, SETUP)
      const whole = new Uint8Array(4)
      expect((yield* session.render("abc", undefined, whole)).filled).toBe(true)
      expect(whole.byteLength).toBe(0)
      const shared = new Uint8Array(16).fill(9)
      const frame = yield* session.render("abc", undefined, shared.subarray(4, 8))
      expect([frame.data[0], frame.filled]).toEqual([3, false])
      expect(shared).toEqual(new Uint8Array(16).fill(9))
    })))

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
          const session = yield* poolSession(fakes(hung).spawn, 2, SETUP)
          const frame = (svg: string) => Effect.exit(Effect.withSpan(session.render(svg), `caller/${svg}`))
          yield* Effect.forEach(["a", "b", "crash"], frame, { concurrency: 3 })
          const cut = yield* Effect.forkChild(frame("hang"))
          yield* Deferred.await(hung)
          yield* Fiber.interrupt(cut)
          // Outside a span, or in one the tracer made off, none is made.
          yield* session.render("plain")
          yield* Effect.withTracerEnabled(frame("off"), false)
        }))
        const workers = Array.filter(spans, (s) => s.name === "effect-diagram/Png/worker")
        const linked = Array.map(
          workers,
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
