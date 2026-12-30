// @vitest-environment happy-dom
/**
 * `Layers.browser`'s own services, built on happy-dom's window: the frame clock on the window's animation frames, the
 * motion preferences following its `prefers-reduced-motion` query, and the announcer's live regions in its document.
 * The window's `requestAnimationFrame` is stubbed, so each frame is run by hand; the reader's setting is flipped in
 * happy-dom's own settings, of which the window tells its media queries' listeners on a resize. Time is the
 * TestClock's, from 0; a wait is bounded on the live clock (2 s), so a check that waits for what never comes fails.
 * Every check is also run on a planted mutant, the preset with that one service swapped for another, which it must
 * reject.
 */
import * as A11y from "@effect-diagram/board/A11y"
import * as Layers from "@effect-diagram/board/Layers"
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Preferences from "@effect-diagram/motion/Preferences"
import { describe, expect, it, vi } from "@effect/vitest"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { rejects } from "../stage/kit.ts"

/** `effect`, waited for 2 s at most on the live clock: what never comes fails the check. */
const within = <A, E, R>(effect: Effect.Effect<A, E, R>) => TestClock.withLive(Effect.timeout(effect, "2 seconds"))

/** A check under `Layers.browser`, with `swap` (a planted mutant's one service, merged last, so it wins) where given. */
const underBrowser = <A, E, R>(check: Effect.Effect<A, E, R>, swap: Layer.Layer<never> = Layer.empty) =>
  Effect.scoped(Effect.provide(check, Layer.merge(Layers.browser, swap)))

/**
 * The window's animation frames, stubbed for the scope: each callback asked for is kept (ids from 1) until `frame`
 * runs those waiting; `asked` is done at the first ask, and `cancelled` lists the ids cancelled.
 */
const stubFrames = Effect.acquireRelease(
  Effect.sync(() => {
    const waiting: Array<FrameRequestCallback> = []
    const cancelled: Array<number> = []
    const asked = Deferred.makeUnsafe<void>()
    let asks = 0
    const request = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      waiting.push(callback)
      Deferred.doneUnsafe(asked, Exit.void)
      asks += 1
      return asks
    })
    const cancel = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      cancelled.push(id)
    })
    return {
      asked,
      cancelled,
      asks: () => asks,
      frame: (time: number) => {
        for (const callback of waiting.splice(0)) callback(time)
      },
      restore: () => {
        request.mockRestore()
        cancel.mockRestore()
      }
    }
  }),
  (stub) => Effect.sync(stub.restore)
)

/** happy-dom's control of its window, as far as these tests use it: the reader's motion setting. */
interface HappyDom {
  readonly settings: { readonly device: { prefersReducedMotion: string } }
}

/** The reader's setting flipped in happy-dom, and the window told as it tells its media queries' listeners: a resize. */
const prefer = (setting: "reduce" | "no-preference") =>
  Effect.sync(() => {
    const happyDom: HappyDom = Reflect.get(window, "happyDOM")
    happyDom.settings.device.prefersReducedMotion = setting
    window.dispatchEvent(new Event("resize"))
  })

/** The page's live region of `level`, as the announcer keeps it. */
const region = (level: "polite" | "assertive") => document.querySelector(`[data-effect-diagram-announcer="${level}"]`)

describe("Layers.browser on a page", () => {
  /**
   * The ticks, read: the clock asks the window for a frame (id 1); at 1000 ms on the TestClock that frame comes (its
   * own time 16), asking for the next (2), and its tick is 1000, the Clock's time; at 1005 the next frame (33) asks for
   * a third and ticks 1005. When the ticks are no longer read, the frame last asked for, 3, is cancelled.
   */
  const onFrames = Effect.gen(function*() {
    const frames = yield* stubFrames
    const seen = yield* Queue.unbounded<number>()
    const clock = yield* FrameClock.FrameClock
    const reading = yield* Effect.forkChild(Stream.runForEach(clock.ticks, (t) => Queue.offer(seen, t)))
    yield* within(Deferred.await(frames.asked))
    yield* TestClock.adjust(1000)
    frames.frame(16)
    expect(yield* within(Queue.take(seen))).toBe(1000)
    yield* TestClock.adjust(5)
    frames.frame(33)
    expect(yield* within(Queue.take(seen))).toBe(1005)
    yield* Fiber.interrupt(reading)
    expect([frames.asks(), frames.cancelled]).toEqual([3, [3]])
  })

  it.effect("the frame clock ticks on the window's animation frames, each stamped with the Clock's time", () =>
    Effect.gen(function*() {
      yield* underBrowser(onFrames)
      // Mutant: frames paced on the Clock at 60 a second, the window's not wired (headless's clock).
      yield* rejects(underBrowser(onFrames, FrameClock.layerFixed(60)))
    }))

  /**
   * Full motion as the page starts (happy-dom's setting: no preference); the reader asks for less, and `reducedMotion`
   * turns true; asks for full motion again, and it turns false.
   */
  const followsTheQuery = Effect.gen(function*() {
    yield* Effect.addFinalizer(() => prefer("no-preference"))
    const { reducedMotion } = yield* Preferences.Preferences
    const until = (value: boolean) =>
      within(Stream.runHead(Stream.filter(SubscriptionRef.changes(reducedMotion), (now) => now === value)))
    expect(yield* SubscriptionRef.get(reducedMotion)).toBe(false)
    yield* prefer("reduce")
    yield* until(true)
    yield* prefer("no-preference")
    yield* until(false)
  })

  it.effect("the motion preferences follow the page's prefers-reduced-motion query as it flips", () =>
    Effect.gen(function*() {
      yield* underBrowser(followsTheQuery)
      // Mutant: the preferences set once, as headless's, the query not followed.
      yield* rejects(underBrowser(followsTheQuery, Preferences.layerStatic(false)))
    }))

  /**
   * Two regions in the page, polite (`role` status) and assertive (alert). On one key, "Picked up b" is said at 0;
   * "b over column 2", at 100, falls within that key's 250 ms window and waits, the region still saying the first, and
   * is said as the window ends at 250. An assertive word on another key is said at once, in the alert region.
   */
  const throttled = Effect.gen(function*() {
    const attributes = (
      el: Element | null
    ) => [el?.getAttribute("aria-live"), el?.getAttribute("role"), el?.getAttribute("aria-atomic")]
    expect([attributes(region("polite")), attributes(region("assertive"))]).toEqual([
      ["polite", "status", "true"],
      ["assertive", "alert", "true"]
    ])
    const announcer = yield* A11y.Announcer
    yield* announcer.announce("Picked up b", { key: "drag" })
    expect(region("polite")?.textContent).toBe("Picked up b")
    yield* TestClock.adjust(100)
    yield* announcer.announce("b over column 2", { key: "drag" })
    expect(region("polite")?.textContent).toBe("Picked up b")
    yield* TestClock.adjust(150)
    expect(region("polite")?.textContent).toBe("b over column 2")
    yield* announcer.announce("Cannot drop here", { level: "assertive", key: "refused" })
    expect(region("assertive")?.textContent).toBe("Cannot drop here")
  })

  /** An announcer that writes each announcement into its region at once: no window per key. */
  const unthrottled = Layer.succeed(
    A11y.Announcer,
    A11y.Announcer.of({
      announce: (message, options) =>
        Effect.sync(() => {
          const el = region(options?.level ?? "polite")
          if (el !== null) el.textContent = message
        })
    })
  )

  it.effect("the announcer says one thing a key within 250 ms, through live regions that go with the layer", () =>
    Effect.gen(function*() {
      yield* underBrowser(throttled)
      expect(document.querySelectorAll("[data-effect-diagram-announcer]").length).toBe(0)
      // Mutant: every announcement said at once.
      yield* rejects(underBrowser(throttled, unthrottled))
    }))
})
