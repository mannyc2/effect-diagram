/**
 * The workbench (`dev viz`): its API answered through the router's web handler (no socket), the page's standalone
 * report, and the live tail of a bundle as it is written.
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Digest from "effect/crypto/Digest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Bundle from "../../src/dev/bundle.ts"
import * as Questions from "../../src/dev/questions.ts"
import * as Workbench from "../../src/dev/workbench.ts"
import * as Page from "../../src/dev/workbench/page.ts"
import * as Report from "../../src/dev/workbench/report.ts"
import { allLines, observedRun } from "./workbench-fixtures.ts"

/** Files and paths, a digest for ETags, and a client that refuses: nothing here may reach the network. */
const Services = Layer.mergeAll(
  BunFileSystem.layer,
  Path.layer,
  Digest.layerWebCrypto,
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) => Effect.die(new Error(`no network in a test: ${request.url}`)))
  )
)

const T0 = 1_700_000_000_000

/** A run whose name would end a `<script>` element were it not escaped. */
const HOSTILE = "</script><script>alert(1)</script>"

/** Six draws, one pass that moved a box, a detour's rays, a rule and a cache: something for each of the page's views. */
const runOf = (run: string, scale: number): Observe.TraceBundle => ({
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

/** A folder holding a run and a slower one as bundles, which the scope removes. */
const runs = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const folder = yield* fs.makeTempDirectoryScoped()
  const from = `${folder}/before.ndjson`
  const against = `${folder}/after.ndjson`
  yield* Bundle.writeBundle(from, runOf("before", 1))
  yield* Bundle.writeBundle(against, runOf("after", 2))
  return { folder, from, against }
})

/** The workbench's routes as a web handler, which the scope disposes. */
const served = (options: Workbench.Options) =>
  Effect.gen(function*() {
    const context = yield* Effect.context<Questions.Services | Digest.Digest>()
    const web = HttpRouter.toWebHandler(
      Workbench.layer(options).pipe(Layer.provide(Layer.succeedContext(context))),
      { disableLogger: true }
    )
    yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()))
    return (path: string, headers: Readonly<Record<string, string>> = {}) =>
      Effect.promise(() => web.handler(new Request(`http://localhost${path}`, { headers })))
  })

const json = (response: Response) => Effect.promise(() => response.json())
const text = (response: Response) => Effect.promise(() => response.text())

const decodeReport = Schema.decodeEffect(Schema.fromJsonString(Report.Report))

/** The report a page holds inline, read back from its `<script type="application/json">` by the report's Schema. */
const inlined = (html: string) => {
  const [, after = ""] = String.split(html, `<script type="application/json" id="ed-data">`)
  const [data] = String.split(after, "</script>")
  return Effect.orDie(decodeReport(data))
}

describe("the workbench's API (src/dev/workbench.ts)", () => {
  it.effect("answers a question as JSON with a strong ETag, and a request that holds it with 304", () =>
    Effect.gen(function*() {
      const { from } = yield* runs
      const get = yield* served({ from })
      const first = yield* get("/api/count?by=name")
      expect(first.status).toBe(200)
      expect(first.headers.get("content-type")).toContain("application/json")
      const etag = first.headers.get("etag") ?? ""
      expect(etag).toMatch(/^"[0-9a-f]{64}"$/)
      const body = yield* json(first)
      expect(body.groups).toEqual(
        expect.arrayContaining([expect.objectContaining({ key: { name: "effect-diagram/draw" }, count: 6 })])
      )

      const again = yield* get("/api/count?by=name", { "if-none-match": etag })
      expect(again.status).toBe(304)
      expect(again.headers.get("etag")).toBe(etag)
      expect(yield* text(again)).toBe("")
      // The comparison is weak, and a list of tags matches when any does.
      expect((yield* get("/api/count?by=name", { "if-none-match": `"other", W/${etag}` })).status).toBe(304)
      expect((yield* get("/api/count?by=name", { "if-none-match": `"other"` })).status).toBe(200)
      // Another answer has another tag.
      const other = yield* get("/api/count?by=name&limit=1")
      expect(other.headers.get("etag")).not.toBe(etag)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("reads each field from its query parameter, and takes the runs it was started on as defaults", () =>
    Effect.gen(function*() {
      const { against, from } = yield* runs
      const get = yield* served({ from, against })
      const passes = yield* json(yield* get("/api/passes?stage=layered&boxes=1&limit=1"))
      expect(passes).toMatchObject({ passes: [{ seq: 0, pass: 1 }], more: 1, frames: [{ seq: 0 }] })
      const slice = yield* json(yield* get("/api/slice?target=a"))
      expect(slice).toMatchObject({ target: "a", found: true })
      const wide = yield* json(yield* get(`/api/wide?from=${encodeURIComponent(against)}&where=type%3Dx`))
      expect(wide).toEqual({ events: [], matched: 0, total: 0 })
      // `diff` compares the run it was started on with the one it was started against.
      const diff = yield* json(yield* get("/api/diff?seed=3"))
      expect(diff.changes).toEqual(expect.arrayContaining([
        expect.objectContaining({ key: { name: "effect-diagram/draw" }, before: { count: 6, ms: 30, mean: 5 } })
      ]))
      expect(diff.comparisons).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: "effect-diagram/draw", deltaPct: 100 })])
      )
      const questions = yield* json(yield* get("/api/questions"))
      expect(questions).toHaveLength(Questions.QUESTIONS.length)
      expect(questions[0]).toMatchObject({ name: "logs", route: "/api/logs", tools: ["ed_obs_logs", "ed_spans_logs"] })
      expect(questions.find((q: { name: string }) => q.name === "match-stats")).toMatchObject({
        route: "/api/match-stats",
        tools: ["ed_obs_match_stats"],
        parameters: { type: "object" }
      })
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("tells what it cannot answer as an RFC 9457 problem", () =>
    Effect.gen(function*() {
      const { folder, from } = yield* runs
      const get = yield* served({ from })
      const missing = yield* get(`/api/count?from=${encodeURIComponent(`${folder}/none.ndjson`)}`)
      expect(missing.status).toBe(404)
      expect(missing.headers.get("content-type")).toContain("application/problem+json")
      const problem = yield* json(missing)
      expect(problem).toMatchObject({ type: "about:blank", status: 404, title: "Not Found" })
      expect(problem.detail).toContain(`${folder}/none.ndjson`)

      const wrong = yield* get("/api/count?limit=many")
      expect(wrong.status).toBe(400)
      expect(yield* json(wrong)).toMatchObject({ status: 400, title: "Bad Request" })

      const unknown = yield* get("/api/nothing")
      expect(unknown.status).toBe(404)
      expect((yield* json(unknown)).detail).toContain("no question nothing")

      const nowhere = yield* get("/elsewhere")
      expect(nowhere.status).toBe(404)
      expect(nowhere.headers.get("content-type")).toContain("application/problem+json")

      const notLive = yield* get(`/api/live?from=${encodeURIComponent(`${folder}/run.bin`)}`)
      expect(notLive.status).toBe(400)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("serves the page with its report inline, the report as JSON, and the metrics", () =>
    Effect.gen(function*() {
      const { against, from } = yield* runs
      const get = yield* served({ from, against })
      const page = yield* get("/")
      expect(page.status).toBe(200)
      expect(page.headers.get("content-type")).toContain("text/html")
      expect(page.headers.get("etag")).toMatch(/^"[0-9a-f]{64}"$/)
      const html = yield* text(page)
      const report = yield* inlined(html)
      expect(report).toMatchObject({ run: "before", source: from, served: true, live: true, ab: { run: "after" } })
      // Served, a page asks for slices when they are clicked rather than holding them all.
      expect(report.slices).toEqual({})

      const api = yield* json(yield* get("/api/report"))
      expect(api).toMatchObject({ run: "before", counts: { spans: 12, frames: 2, rays: 1, marks: 2 } })

      const metrics = yield* text(yield* get("/metrics"))
      expect(metrics).toContain("effect_diagram_workbench_answers")
    }).pipe(Effect.scoped, Effect.provide(Services)))
})

describe("the workbench's page as a standalone report (dev viz --html)", () => {
  it.effect("holds its report inline, its sections, every slice, and nothing from elsewhere", () =>
    Effect.gen(function*() {
      const { against, folder, from } = yield* runs
      // Its folder is not there yet: writing the report makes it.
      const file = `${folder}/out/report/report.html`
      yield* Workbench.writeReport(file, { from, against })
      const html = yield* FileSystem.FileSystem.use((fs) => fs.readFileString(file))

      expect(html).toMatch(/^<!doctype html>/i)
      for (const section of Page.SECTIONS) expect(html).toContain(`id="${section}"`)
      expect(html).toContain(`<script type="application/json" id="ed-data">`)
      expect(html).not.toMatch(/<script[^>]+src=/)
      expect(html).not.toMatch(/<link[^>]+href=/)
      expect(html).not.toContain("https://")
      expect(html).toContain("default-src 'none'")

      const report = yield* inlined(html)
      expect(report).toMatchObject({
        run: "before",
        source: from,
        served: false,
        live: false,
        counts: { spans: 12, entries: 5, frames: 2, rays: 1, marks: 2 }
      })
      expect(report.frames[1]?.moved).toEqual([expect.objectContaining({ id: "a", dx: 4, dy: 3 })])
      expect(report.rays).toEqual([expect.objectContaining({ edge: "e1", rays: [0, 0, 5, 5] })])
      expect(Record.keys(report.slices).sort()).toEqual(["a", "b"])
      expect(report.slices["a"]?.found).toBe(true)
      expect(report.stats.caches).toEqual([expect.objectContaining({ cache: "visual", hit: 1 })])
      expect(report.critical.steps.length).toBeGreaterThan(0)
      expect(String.startsWith("<svg")(report.flame)).toBe(true)
      expect(report.ab?.diff).toContain("--- effect-diagram-test before")
      expect(report.ab?.comparisons).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: "effect-diagram/draw", deltaPct: 100 })])
      )
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("escapes what a run says, so no run can end the data's element or the page's title", () =>
    Effect.gen(function*() {
      const bundle = { ...runOf(HOSTILE, 1), service: `<b>"service"</b> & co` }
      const html = yield* Page.render(Report.make(bundle, { source: "a\u2028b" }))
      expect(html).not.toContain(HOSTILE)
      expect(html).not.toContain("<b>")
      expect(html).not.toContain("\u2028")
      expect(html).toContain("&lt;b&gt;&quot;service&quot;&lt;/b&gt; &amp; co")
      // What is escaped reads back as it was.
      expect(yield* inlined(html)).toMatchObject({ run: HOSTILE, source: "a\u2028b" })
      expect(Page.escapeJson(`"</script>&\u2029"`)).toBe(`"\\u003c/script\\u003e\\u0026\\u2029"`)
    }))
})

describe("the workbench over an observed run", () => {
  it.effect("serves every view's data in the page and the API, and in the standalone report", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const from = `${folder}/before.ndjson`
      const against = `${folder}/after.ndjson`
      yield* fs.writeFileString(from, Array.join(yield* allLines(observedRun("before")), "\n"))
      yield* fs.writeFileString(against, Array.join(yield* allLines(observedRun("after", 60)), "\n"))
      const get = yield* served({ from, against })
      const page = yield* inlined(yield* text(yield* get("/")))
      const api = yield* json(yield* get("/api/report"))
      const file = `${folder}/report.html`
      yield* Workbench.writeReport(file, { from, against })
      const written = yield* inlined(yield* fs.readFileString(file))
      for (const report of [page, api, written]) {
        expect(report).toMatchObject({
          counts: { pins: 3 },
          lintStage: { stage: "lint", warning: 4, elsewhere: 0 },
          geometryDiffs: {
            passes: [{ from: 7, to: 10, diff: { maxDeltaPx: 24 } }],
            against: { before: { run: "before" }, after: { run: "after" }, diff: { maxDeltaPx: 36 } }
          },
          convergence: { series: [{ name: "layout/stress stress", n: 5 }], more: 0 }
        })
        expect(report.rtreeBounds).toHaveLength(2)
        expect(report.problemPins).toHaveLength(3)
        expect(report.swimlanes.lanes).toHaveLength(7)
        expect(report.swimlanes.flows).toHaveLength(4)
      }
      const steps = written.slices["nodes/n1"]?.steps ?? []
      expect(steps[steps.length - 1]).toMatchObject({ kind: "seed", detail: { seed: 910001, law: "stable" } })
      // Looking at a run writes nothing beside it.
      expect((yield* fs.readDirectory(folder)).sort()).toEqual(["after.ndjson", "before.ndjson", "report.html"])
    }).pipe(Effect.scoped, Effect.provide(Services)))
})

describe("the workbench's live tail (/api/live)", () => {
  it.live("streams a line appended to a bundle as it is written, as a Server-Sent Event", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* fs.makeTempDirectoryScoped()
      const file = `${folder}/live.ndjson`
      const lines = Array.filter(String.split(yield* Bundle.ndjsonText(runOf("live", 1)), "\n"), String.isNonEmpty)
      const appended = Option.getOrElse(Array.findFirst(lines, String.includes(`"DetourStep"`)), () => "")
      expect(appended).not.toBe("")
      yield* fs.writeFileString(file, `${lines[0]}\n`)

      const get = yield* served({ from: file })
      const response = yield* get("/api/live")
      expect(response.status).toBe(200)
      expect(response.headers.get("content-type")).toContain("text/event-stream")
      const reader = response.body!.getReader()
      yield* Effect.addFinalizer(() => Effect.promise(() => reader.cancel()))
      const decoder = new TextDecoder()
      const received: Array<string> = []
      const until = (seen: (all: string) => boolean) =>
        Effect.gen(function*() {
          while (!seen(Array.join(received, ""))) {
            const chunk = yield* Effect.promise(() => reader.read())
            if (chunk.done) break
            received.push(decoder.decode(chunk.value, { stream: true }))
          }
          return Array.join(received, "")
        }).pipe(Effect.timeout("10 seconds"))

      // It starts at the end of what is written, telling the browser how soon to come back.
      expect(yield* until(String.includes("retry:"))).toContain("retry: 1000")
      const size = (yield* fs.stat(file)).size
      yield* fs.writeFileString(file, `${appended}\n`, { flag: "a" })
      const all = yield* until(String.includes("event: entry"))
      expect(all).not.toContain("event: header")
      expect(all).toContain(`id: ${Number(size) + new TextEncoder().encode(appended).length + 1}\nevent: entry\n`)
      expect(all).toContain(`data: ${appended}\n\n`)
    }).pipe(Effect.scoped, Effect.provide(Services)))
})
