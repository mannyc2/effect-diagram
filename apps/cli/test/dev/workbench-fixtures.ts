/**
 * What the workbench's tests share: the services it needs (no network), a run with something for each of the page's
 * views, a folder of two such runs, and the workbench's routes as a web handler asked with any method and headers.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as Array from "effect/Array"
import * as Digest from "effect/crypto/Digest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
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

const inSpan = (seq: number, span: string, event: Observe.Event): Observe.Entry => ({
  seq,
  at: T0 + 10 + seq,
  trace: "t1",
  span,
  event
})

/** A scene's boxes as a draw places them: eight nodes in two rows, each with its label, and a line's id. */
const sceneOf = (shift: number, more: ReadonlyArray<Observe.Box> = []): ReadonlyArray<Observe.Box> => [
  ...Array.flatMap(Array.makeBy(8, (i) => i), (i): ReadonlyArray<Observe.Box> => {
    const x = 160 * (i % 4) + (i === 1 ? shift : 0)
    const y = 120 * Math.floor(i / 4) + (i === 1 ? shift / 2 : 0)
    const part = `nodes/n${i}`
    return [{ id: part, part, x, y, w: 100, h: 50 }, { id: `${part}#label`, part, x: x + 20, y: y + 15, w: 60, h: 20 }]
  }),
  ...more
]

const routes: ReadonlyArray<Observe.Route> = [{ id: "edges/n0->n1", points: [100, 25, 130, 25, 130, 40, 160, 40] }]

/**
 * A law's draw, observed whole: what each of the page's views is of. Its seed is on the law's span alone; its layout
 * converges over five rounds; its painted scene moved, added and dropped a box; a rule could not be honoured, a detour
 * ran out and a check counted overlaps; and it handed work to a worker's fiber, beside a span that never ended.
 */
export const observedRun = (run: string, shift = 24): Observe.TraceBundle => {
  const span = (
    id: string,
    name: string,
    start: number,
    ms: number,
    more: Partial<Observe.SpanData> = {}
  ): Observe.SpanData => ({
    name: `effect-diagram/${name}`,
    trace: "t1",
    id,
    start: T0 + start,
    ms,
    ok: true,
    attrs: {},
    fiber: "#1",
    ...more
  })
  return {
    version: 1,
    service: "effect-diagram-test",
    run,
    started: T0,
    spans: [
      span("law", "law", 0, 60, { attrs: { law: "stable", seed: 910001, type: "flowchart" } }),
      span("draw", "draw", 5, 30, { parent: "law" }),
      span("layout", "layout", 8, 14, { parent: "draw" }),
      span("solve", "Solver/solve", 10, 6, { parent: "layout" }),
      span("write", "Png/write", 38, 20, { parent: "law" }),
      span("worker", "Png/worker", 40, 15, {
        fiber: "#7",
        links: [{ trace: "t1", span: "write", attrs: { "ed.link": "render.worker" } }]
      }),
      span("sync", "eventlog/sync", 50, 6, {
        fiber: "#9",
        ok: false,
        links: [{ trace: "t1", span: "draw", attrs: { "ed.link": "eventlog.outbox" } }]
      }),
      span("drag", "drag/render", 45, 4, {
        fiber: "#8",
        links: [{ trace: "t1", span: "draw", attrs: { "drag.link": "pointer" } }]
      })
    ],
    entries: [
      ...Array.map([900, 320, 140, 96, 95.5], (value, round) =>
        inSpan(round, "layout", {
          _tag: "EngineRound",
          engine: "layout/stress",
          phase: "stress",
          round,
          value,
          moved: 8 - round
        })),
      inSpan(5, "layout", { _tag: "DetourStep", edge: "n0->n1", tries: 3, exhausted: false, obstacles: 2 }),
      inSpan(6, "draw", {
        _tag: "DetourStep",
        edge: "edges/n0->n1",
        tries: 12,
        exhausted: true,
        obstacles: 4,
        rays: [100, 25, 160, 40]
      }),
      inSpan(7, "draw", {
        _tag: "PassSnapshot",
        stage: "draw/pass",
        pass: 1,
        boxes: sceneOf(0, [{ id: "legend", x: 0, y: 220, w: 80, h: 30 }]),
        routes
      }),
      inSpan(8, "draw", {
        _tag: "WideEvent",
        unit: "scene/overlaps",
        ms: 0.7,
        ok: false,
        fields: { marks: 16, texts: 8, pairs: 12, findings: 2, "code.overlap": 2 }
      }),
      inSpan(9, "paint", {
        _tag: "RuleEval",
        rule: "warm",
        target: "nodes/n1",
        property: "fill",
        outcome: "unhonored"
      }),
      inSpan(10, "draw", {
        _tag: "PassSnapshot",
        stage: "draw/paint",
        pass: 1,
        boxes: sceneOf(shift, [{ id: "title", x: 200, y: 220, w: 120, h: 30 }]),
        routes
      }),
      inSpan(11, "draw", { _tag: "WideEvent", unit: "draw", ms: 30, ok: true, fields: { type: "flowchart" } })
    ],
    dropped: 0,
    breadcrumbs: [{
      trace: "t1",
      id: "hung",
      parent: "law",
      name: "effect-diagram/board/commit",
      start: T0 + 30,
      ms: 0,
      ok: true,
      fiber: "#9",
      attrs: {}
    }]
  }
}

const encodeLine = Schema.encodeEffect(Observe.BundleLineJson)

/** A bundle's every line as NDJSON, the breadcrumbs' and the metrics' too, as a run written as it goes holds them. */
export const allLines = (bundle: Observe.TraceBundle) =>
  Effect.forEach(Observe.linesOf(bundle), (l) => encodeLine(l), { concurrency: 1 })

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
