/**
 * `Png.layerWebWorkers` over a `Worker` of the tests' own in place of the browser's: the module each worker starts
 * from, what crosses to it and back, how it fails and when it ends. And that module run: a worker's own answers, drawn
 * by resvg.
 */
import * as Png from "@effect-diagram/render/Png"
import { describe, expect, it } from "@effect/vitest"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as RpcClient from "effect/rpc/RpcClient"
import * as RpcWorker from "effect/rpc/RpcWorker"
import * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as Worker from "effect/workers/Worker"
import { resolveObjectURL } from "node:buffer"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { Requests, Setup } from "./fakeWorkers.ts"

/** A web worker as the page sees it: what it is posted, and the events the test sends from it. */
class Page extends EventTarget {
  static made: Array<Page> = []
  readonly posted: Array<readonly [message: unknown, transfer: unknown]> = []
  terminated = false
  readonly url: string
  readonly options: unknown
  constructor(url: string, options: unknown) {
    super()
    this.url = url
    this.options = options
    Page.made.push(this)
  }
  postMessage(message: unknown, transfer: unknown) {
    this.posted.push([message, transfer])
  }
  terminate() {
    this.terminated = true
  }
  /** A message from the worker's side. */
  says(data: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data }))
  }
  fails(message: string, error: unknown) {
    this.dispatchEvent(Object.assign(new Event("error"), { message, error }))
  }
}

/** Runs with `Page` as the global `Worker`, those made before forgotten. */
const inPage = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      Page.made = []
      return Object.getOwnPropertyDescriptor(globalThis, "Worker")
    }),
    () => {
      Object.defineProperty(globalThis, "Worker", { value: Page, configurable: true, writable: true })
      return effect
    },
    (before) =>
      Effect.sync(() => {
        if (before === undefined) Reflect.deleteProperty(globalThis, "Worker")
        else Object.defineProperty(globalThis, "Worker", before)
      })
  )

/** The text of a module a worker starts from. */
const textAt = (url: string | undefined): Promise<string> => resolveObjectURL(url ?? "")?.text() ?? Promise.resolve("")

describe("Png.layerWebWorkers", () => {
  it.effect("fails to build where there are no Web Workers, and says what to use", () =>
    Effect.gen(function*() {
      const why = yield* Effect.flip(Effect.scoped(Layer.build(Png.layerWebWorkers)))
      expect(why).toBeInstanceOf(Png.PngError)
      expect(why.message).toMatch(/^Png\.layerWebWorkers needs Web Workers .*layerWasm$/)
    }))

  it.effect("starts a worker from a module that runs the pool's, for as long as the layer is open", () =>
    inPage(Effect.gen(function*() {
      const url = yield* Effect.scoped(Effect.gen(function*() {
        const platform = yield* Layer.build(Png.layerWebWorkers)
        const spawn = Context.get(platform, Worker.Spawner)
        spawn(0)
        spawn(1)
        const [one, two] = Page.made
        expect(one?.options).toEqual({ type: "module" })
        expect(two?.url).toBe(one?.url)
        const text = yield* Effect.promise(() => textAt(one?.url))
        const [imports, module = "", runs] = String.split(text, `"`)
        expect(`${imports}_${runs}`).toBe("import { run } from _; run()")
        expect(module).toMatch(/^file:.*\/worker\.ts$/)
        return one?.url ?? ""
      }))
      // The module goes with the layer.
      expect(resolveObjectURL(url)).toBeUndefined()
    })))

  /** A worker started through the layer, what it says handed to `heard`. */
  const started = (heard: Array<unknown>, onSpawn: Effect.Effect<void>) =>
    Effect.gen(function*() {
      const built = yield* Layer.build(Png.layerWebWorkers)
      const worker = yield* Context.get(built, Worker.WorkerPlatform).spawn(3).pipe(Effect.provideContext(built))
      const running = yield* Effect.forkScoped(
        worker.run((message) => Effect.sync(() => void heard.push(message)), { onSpawn }),
        { startImmediately: true }
      )
      const [page] = Page.made
      if (page === undefined) return yield* Effect.die("no worker was started")
      return { worker, running, page }
    })

  it.effect("carries what is said both ways once the worker is ready, and ends it with its scope", () =>
    inPage(Effect.gen(function*() {
      const heard: Array<unknown> = []
      const ready = yield* Deferred.make<void>()
      const page = yield* Effect.scoped(Effect.gen(function*() {
        const { page, running, worker } = yield* started(heard, Effect.asVoid(Deferred.succeed(ready, undefined)))
        page.says([0])
        yield* Deferred.await(ready)
        const buffer = new ArrayBuffer(4)
        yield* worker.send({ ask: 1 }, [buffer])
        yield* Effect.yieldNow
        expect(page.posted).toEqual([[[0, { ask: 1 }], [buffer]]])
        page.says([1, "drawn"])
        yield* Effect.yieldNow
        expect(heard).toEqual(["drawn"])
        expect(page.terminated).toBe(false)
        yield* Fiber.interrupt(running)
        expect(page.terminated).toBe(true)
        return page
      }))
      // Nothing it says after its end is heard.
      page.says([1, "late"])
      yield* Effect.yieldNow
      expect(heard).toEqual(["drawn"])
    })))

  it.effect.each([["out of memory", "out of memory"], ["", "a worker failed"]] as const)(
    "fails a worker that raises an error, with its message: %o",
    ([message, said]) =>
      inPage(Effect.scoped(Effect.gen(function*() {
        const { page, running } = yield* started([], Effect.void)
        const cause = new Error("beneath")
        page.fails(message, cause)
        const why = yield* Effect.flip(Fiber.join(running))
        expect(why.message).toContain(said)
        expect(why.reason.cause).toBe(cause)
        expect(page.terminated).toBe(true)
      })))
  )
})

/** A PNG of one red pixel. */
const RED = Result.getOrThrow(Base64.decode(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=="
))

/** The function a worker's module runs on a port. */
const isRun = (u: unknown): u is { readonly run: (port?: unknown) => void } =>
  Predicate.hasProperty(u, "run") && Predicate.isFunction(u.run)

describe("a worker's module", () => {
  /** A client of a worker that runs the module on a channel's other end, sent `setup` as the pool sends one. */
  const client = Effect.fnUntraced(function*(setup: Setup) {
    const boot = yield* inPage(Effect.scoped(Effect.gen(function*() {
      const built = yield* Layer.build(Png.layerWebWorkers)
      Context.get(built, Worker.Spawner)(0)
      return yield* Effect.promise(() => textAt(Page.made[0]?.url))
    })))
    const [, href = ""] = /"([^"]+)"/.exec(boot) ?? []
    const module: unknown = yield* Effect.promise(() => import(/* @vite-ignore */ href))
    if (!isRun(module)) return yield* Effect.die("the module runs nothing")
    const channel = new MessageChannel()
    /** The worker's own end, its listeners counted. */
    const listening = { count: 0 }
    const port = {
      postMessage: (message: unknown, transfer: ReadonlyArray<Transferable>) =>
        channel.port2.postMessage(message, [...transfer]),
      addEventListener: (type: "message", listener: (event: MessageEvent<unknown>) => void) => {
        listening.count++
        channel.port2.addEventListener(type, listener)
      },
      removeEventListener: (type: "message", listener: (event: MessageEvent<unknown>) => void) => {
        listening.count--
        channel.port2.removeEventListener(type, listener)
      }
    }
    const platform = Worker.makePlatform<MessagePort>()({
      setup: ({ worker }) => Effect.succeed(worker),
      listen: ({ emit, port: own, scope }) => {
        const onMessage = (event: MessageEvent<unknown>) => emit(event.data)
        own.addEventListener("message", onMessage)
        return Scope.addFinalizer(scope, Effect.sync(() => own.removeEventListener("message", onMessage)))
      }
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => (channel.port1.close(), channel.port2.close())))
    channel.port1.start()
    channel.port2.start()
    const protocol = yield* RpcClient.makeProtocolWorker({ size: 1 }).pipe(
      Effect.provideService(Worker.WorkerPlatform, platform),
      Effect.provideService(Worker.Spawner, () => {
        module.run(port)
        return channel.port1
      }),
      Effect.provideService(
        RpcWorker.InitialMessage,
        Effect.orDie(RpcWorker.makeInitialMessage(Setup, Effect.succeed(setup)))
      )
    )
    const { Render } = yield* RpcClient.make(Requests).pipe(Effect.provideService(RpcClient.Protocol, protocol))
    return { Render, listening, close: Effect.sync(() => channel.port1.postMessage([1])) }
  })

  const svgOf = (inside: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2" font-family="none">${inside}</svg>`

  it.effect("sets resvg up from its setup, draws each frame it is asked for, and ends when told to", () =>
    Effect.scoped(Effect.gen(function*() {
      const file = fileURLToPath(import.meta.resolve("@resvg/resvg-wasm/index_bg.wasm"))
      const wasm = yield* Effect.promise(() =>
        readFile(file).then((bytes) => WebAssembly.compile(new Uint8Array(bytes)))
      )
      const picture = "https://pictures.invalid/0"
      const { Render, close, listening } = yield* client({ wasm, fonts: [], images: [], scale: 2, format: "rgba" })
      const frame = yield* Render({ svg: svgOf(`<rect width="1" height="2" fill="#c86432"/>`) })
      expect([frame.width, frame.height, frame.filled]).toEqual([6, 4, false])
      expect([...frame.data.subarray(4, 12)]).toEqual([200, 100, 50, 255, 0, 0, 0, 0])
      // Into the buffer handed over, which comes back in place of the one that left.
      const target = new Uint8Array(96).fill(9)
      const filled = yield* Render({ svg: svgOf(""), target })
      expect([filled.filled, filled.data.length, target.length]).toEqual([true, 96, 0])
      expect(new Set(filled.data)).toEqual(new Set([0]))
      const why = yield* Effect.flip(Render({ svg: "<svg" }))
      expect(why).toBeInstanceOf(Png.PngError)
      const again = yield* Render({
        svg: svgOf(`<image href="${picture}" width="3" height="2" preserveAspectRatio="none"/>`),
        images: [[picture, RED]]
      })
      expect([...again.data.subarray(0, 4)]).toEqual([255, 0, 0, 255])
      expect(listening.count).toBe(1)
      yield* close
      yield* Effect.promise(() => new Promise((done) => setImmediate(done)))
      yield* Effect.promise(() => new Promise((done) => setImmediate(done)))
      expect(listening.count).toBe(0)
      // resvg starts once in a process: a second worker in this one fails each frame with why its setup failed.
      const second = yield* client({ wasm, fonts: [], images: [], scale: 2, format: "rgba" })
      const refused = yield* Effect.flip(second.Render({ svg: svgOf("") }))
      expect(refused).toBeInstanceOf(Png.PngError)
      expect(refused.message).toContain("Already initialized")
      yield* second.close
    })))
})
