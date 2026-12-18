/**
 * What the workbench's tests share: the services it needs (no network), a run with something for each of the page's
 * views, a folder of two such runs, and the workbench's routes as a web handler asked with any method and headers.
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as Array from "effect/Array"
import * as Digest from "effect/crypto/Digest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Bundle from "../../src/dev/bundle.ts"
import type * as Questions from "../../src/dev/questions.ts"
import * as Workbench from "../../src/dev/workbench.ts"

/** Files and paths, a digest for ETags, and a client that refuses: nothing here may reach the network. */
export const Services = Layer.mergeAll(
  BunFileSystem.layer,
  Path.layer,
  Digest.layerWebCrypto,
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) => Effect.die(new Error(`no network in a test: ${request.url}`)))
  )
)

export const T0 = 1_700_000_000_000

/** Six draws, one pass that moved a box, a detour's rays, a rule and a cache: something for each of the page's views. */
export const runOf = (run: string, scale: number): Observe.TraceBundle => ({
  version: 1,
  service: "effect-diagram-test",
  run,
  started: T0,
  spans: Array.flatMap([4, 5, 6, 4, 5, 6], (ms, i) => [
    { name: "effect-diagram/draw", trace: "t1", id: `d${i}`, start: T0 + i * 10, ms: ms * scale, ok: true, attrs: {} },
    {
      name: "effect-diagram/layout",
      trace: "t1",
      id: `l${i}`,
      parent: `d${i}`,
      start: T0 + i * 10 + 1,
      ms: 2 * scale,
      ok: true,
      attrs: {}
    }
  ]),
  entries: [
    {
      seq: 0,
      at: T0 + 1,
      trace: "t1",
      span: "d0",
      event: {
        _tag: "PassSnapshot",
        stage: "layered",
        pass: 1,
        boxes: [{ id: "a", x: 0, y: 0, w: 10, h: 10 }, { id: "b", x: 20, y: 0, w: 10, h: 10 }],
        routes: [{ id: "e1", points: [10, 5, 20, 5] }]
      }
    },
    {
      seq: 1,
      at: T0 + 2,
      trace: "t1",
      span: "d0",
      event: {
        _tag: "PassSnapshot",
        stage: "layered",
        pass: 2,
        boxes: [{ id: "a", x: 4, y: 3, w: 10, h: 10 }, { id: "b", x: 20, y: 0, w: 10, h: 10 }]
      }
    },
    {
      seq: 2,
      at: T0 + 2.5,
      trace: "t1",
      span: "d0",
      event: { _tag: "DetourStep", edge: "e1", tries: 2, exhausted: false, obstacles: 1, rays: [0, 0, 5, 5] }
    },
    {
      seq: 3,
      at: T0 + 3,
      event: { _tag: "RuleEval", rule: "fill-node", target: "a", property: "fill", outcome: "applied" }
    },
    { seq: 4, at: T0 + 3.5, event: { _tag: "CacheOp", cache: "visual", op: "hit" } }
  ],
  dropped: 0
})

/** A temporary folder the scope removes, as it is on disk (every link in its path resolved). */
export const folderOf = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  return yield* fs.realPath(yield* fs.makeTempDirectoryScoped())
})

/** A folder holding a run and a slower one as bundles, which the scope removes. */
export const runs = Effect.gen(function*() {
  const folder = yield* folderOf
  const from = `${folder}/before.ndjson`
  const against = `${folder}/after.ndjson`
  yield* Bundle.writeBundle(from, runOf("before", 1))
  yield* Bundle.writeBundle(against, runOf("after", 2))
  return { folder, from, against }
})

/** The workbench's routes as a web handler, which the scope disposes, and the layers its requests run beside. */
export const servedWith = (options: Workbench.Options, beside: Layer.Layer<never> = Layer.empty) =>
  Effect.gen(function*() {
    const context = yield* Effect.context<Questions.Services | Digest.Digest>()
    const web = HttpRouter.toWebHandler(
      Workbench.layer(options).pipe(Layer.provideMerge(beside), Layer.provide(Layer.succeedContext(context))),
      { disableLogger: true }
    )
    yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()))
    return (path: string, init: RequestInit = {}) =>
      Effect.promise(() => web.handler(new Request(`http://localhost${path}`, init)))
  })

/** The workbench's routes as a web handler asked with `GET` and these headers. */
export const served = (options: Workbench.Options) =>
  Effect.map(
    servedWith(options),
    (ask) => (path: string, headers: Readonly<Record<string, string>> = {}) => ask(path, { headers })
  )

export const json = (response: Response) => Effect.promise(() => response.json())
export const text = (response: Response) => Effect.promise(() => response.text())

/** A query parameter's value, as a URL holds it. */
export const q = encodeURIComponent
