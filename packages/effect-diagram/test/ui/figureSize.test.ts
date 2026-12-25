// @vitest-environment happy-dom
/**
 * What the box of a `Figure` tells it (`figure.ts`): its width, by which it takes its form, and whether the reader asks
 * for less motion. What it does with them is in `server.test.ts`. happy-dom lays nothing out, so the page's
 * `ResizeObserver` is the test's own, and tells the boxes written here as a browser would: the content box as it lies
 * on the page in `contentRect`, its sides by the direction of the text in `contentBoxSize`, and the box out to its
 * border in `borderBoxSize`, here 20 px more on every side.
 */
import { describe, expect, it, vi } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Record from "effect/Record"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { measured } from "../../../board/src/ui/figure.ts"

/** A content box on the page, in px, its text running across or, `vertical`, down. */
interface Box {
  readonly width: number
  readonly height: number
  readonly vertical?: boolean
}

/** A box as the page's observer tells it. */
const entryOf = (target: Element, { height, vertical, width }: Box): ResizeObserverEntry => {
  const inlineSize = vertical === true ? height : width
  const blockSize = vertical === true ? width : height
  return {
    target,
    contentRect: new DOMRect(20, 20, width, height),
    contentBoxSize: [{ inlineSize, blockSize }],
    devicePixelContentBoxSize: [{ inlineSize, blockSize }],
    borderBoxSize: [{ inlineSize: inlineSize + 40, blockSize: blockSize + 40 }]
  }
}

/** Globals of the page replaced for the scope: on its window, where Effect asks for them, and as the test sees them. */
const stubbed = (globals: Readonly<Record<string, unknown>>) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const page = document.defaultView ?? window
      return Array.map(Record.toEntries(globals), ([name, value]) => {
        const was = Object.getOwnPropertyDescriptor(page, name)
        Object.defineProperty(page, name, { configurable: true, writable: true, value })
        vi.stubGlobal(name, value)
        return { page, name, was }
      })
    }),
    (stubs) =>
      Effect.sync(() => {
        vi.unstubAllGlobals()
        for (const { name, page, was } of stubs) {
          if (was === undefined) Reflect.deleteProperty(page, name)
          else Object.defineProperty(page, name, was)
        }
      })
  )

/** The first `n` things a figure hears as the page tells its boxes in turn, and how many observers watch it after. */
const heard = (n: number, boxes: ReadonlyArray<Box>, less = false) =>
  Effect.scoped(Effect.gen(function*() {
    const asked = yield* Deferred.make<void>()
    class Observer implements ResizeObserver {
      readonly report: ResizeObserverCallback
      constructor(report: ResizeObserverCallback) {
        this.report = report
      }
      observe() {
        watching.add(this)
        Deferred.doneUnsafe(asked, Exit.void)
      }
      unobserve() {
        watching.delete(this)
      }
      disconnect() {
        watching.delete(this)
      }
    }
    const watching = new Set<Observer>()
    yield* stubbed({
      ResizeObserver: Observer,
      matchMedia: (query: string) => ({ matches: less && query === "(prefers-reduced-motion: reduce)" })
    })
    const node = document.createElement("div")
    const reading = yield* Effect.forkScoped(Stream.runCollect(Stream.take(measured(node), n)), {
      startImmediately: true
    })
    yield* Deferred.await(asked)
    for (const observer of watching) {
      for (const box of boxes) observer.report([entryOf(node, box)], observer)
    }
    return { told: yield* Fiber.join(reading), watching: watching.size }
  }))

/** The widths among the first `n` things heard. */
const widths = (n: number, boxes: ReadonlyArray<Box>) =>
  Effect.map(heard(n, boxes), ({ told }) => Array.map(told, (m) => m.width))

/** The widths a figure hears in a second on an element of a page whose `globals` are these. */
const heardWith = (globals: Readonly<Record<string, unknown>>) =>
  Effect.scoped(Effect.gen(function*() {
    const node = document.createElement("div")
    yield* stubbed(globals)
    const told: Array<number> = []
    const listening = Stream.runForEach(measured(node), ({ width }) => Effect.sync(() => void told.push(width)))
    const reading = yield* Effect.forkScoped(Effect.timeoutOption(listening, "1 second"), { startImmediately: true })
    yield* TestClock.adjust("1 second")
    yield* Fiber.join(reading)
    return told
  }))

describe("the box of a figure", () => {
  it.effect("tells its width in whole px, the nearest", () =>
    Effect.gen(function*() {
      expect(yield* widths(2, [{ width: 300.4, height: 20 }, { width: 300.6, height: 20 }])).toEqual([300, 301])
    }))

  it.effect("tells nothing until it is laid out, nor while it is thinner than half a px", () =>
    Effect.gen(function*() {
      const boxes = [{ width: 0, height: 0 }, { width: 0.4, height: 20 }, { width: 300, height: 20 }]
      expect(yield* widths(1, boxes)).toEqual([300])
    }))

  it.effect("tells how wide it lies on the page where the text runs down it", () =>
    Effect.gen(function*() {
      expect(yield* widths(1, [{ width: 300, height: 20, vertical: true }])).toEqual([300])
    }))

  it.effect("tells whether the reader asks for less motion", () =>
    Effect.gen(function*() {
      const box = { width: 300, height: 20 }
      expect((yield* heard(1, [box])).told).toEqual([{ width: 300, reduced: false }])
      expect((yield* heard(1, [box], true)).told).toEqual([{ width: 300, reduced: true }])
    }))

  it.effect("is watched no more once its figure is gone", () =>
    Effect.gen(function*() {
      expect((yield* heard(1, [{ width: 300, height: 20 }])).watching).toBe(0)
    }))

  it.effect("tells nothing, and does not fail, on a page with no ResizeObserver", () =>
    Effect.gen(function*() {
      expect(yield* heardWith({ ResizeObserver: undefined })).toEqual([])
    }))

  it.effect("tells nothing, and does not fail, where the globals of a page are missing", () =>
    Effect.gen(function*() {
      expect(yield* heardWith({ ResizeObserver: undefined, HTMLElement: undefined })).toEqual([])
    }))
})
