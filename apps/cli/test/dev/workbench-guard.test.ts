/**
 * The workbench's guard (`src/dev/workbench.ts`, `src/dev/workbench/guard.ts`): a `GET` writes no file, a path a
 * request names is read only inside the folders the workbench may read, only requests addressed to this machine (or the
 * Mac's mirror of it) and made from it are answered, every answer is secured, and the HTTP protocol is kept
 * (`If-None-Match`, 405, CORS on the OTLP proxy, no server span for what would only fill a trace).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Metric from "effect/Metric"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Result from "effect/Result"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import * as Tracer from "effect/Tracer"
import { createHash } from "node:crypto"
import * as Http from "node:http"
import { vi } from "vitest"
import * as Bundle from "../../src/dev/bundle.ts"
import * as Questions from "../../src/dev/questions.ts"
import * as Workbench from "../../src/dev/workbench.ts"
import * as Guard from "../../src/dev/workbench/guard.ts"
import * as Page from "../../src/dev/workbench/page.ts"
import * as Report from "../../src/dev/workbench/report.ts"
import {
  folderOf,
  json,
  observedRun,
  q,
  runOf,
  runs,
  served,
  servedWith,
  Services,
  text
} from "./workbench-fixtures.ts"

const status = (response: Response) => response.status

/** A tracer that keeps every span it makes. */
const recording = () => {
  const spans: Array<Tracer.Span> = []
  const tracer = Tracer.make({
    span: (options) => {
      const span = new Tracer.NativeSpan(options)
      spans.push(span)
      return span
    }
  })
  return { spans, tracer }
}

describe("the workbench writes no file over GET (C1)", () => {
  it.effect("refuses out on a question that writes, and answers repro with its zip", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const { folder, from } = yield* runs
      const get = yield* served({ from })
      for (const name of ["perfetto", "flamegraph", "repro"]) {
        const target = `${folder}/${name}-out`
        const refused = yield* get(`/api/${name}?out=${q(target)}`)
        expect(refused.status).toBe(400)
        expect(refused.headers.get("content-type")).toContain("application/problem+json")
        expect((yield* json(refused)).detail).toContain("out writes a file")
        expect(yield* fs.exists(target)).toBe(false)
      }
      // Without `out`, a question that may write answers with the text itself.
      const perfetto = yield* json(yield* get("/api/perfetto"))
      expect(perfetto.file).toBeUndefined()
      expect(typeof perfetto.text).toBe("string")

      // `repro` is the zip's bytes, saved by the browser, and nothing is written where the server runs.
      const written = path.resolve("repro-before.zip")
      const existed = yield* fs.exists(written)
      const zip = yield* get("/api/repro")
      expect(zip.status).toBe(200)
      expect(zip.headers.get("content-type")).toBe("application/zip")
      expect(zip.headers.get("content-disposition")).toBe(`attachment; filename="repro-before.zip"`)
      const bytes = new Uint8Array(yield* Effect.promise(() => zip.arrayBuffer()))
      expect(Array.fromIterable(bytes.subarray(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04])
      expect(yield* fs.exists(written)).toBe(existed)

      const listed = yield* json(yield* get("/api/questions"))
      const writes = (name: string) => listed.find((l: { name: string }) => l.name === name)?.writes
      expect([writes("count"), writes("perfetto"), writes("flamegraph"), writes("repro")]).toEqual([
        "never",
        "out",
        "out",
        "always"
      ])
    }).pipe(Effect.scoped, Effect.provide(Services)))
})

describe("the workbench reads only inside the folders it may (C2)", () => {
  /** The run's folder, a folder outside it with a bundle, and links from inside to outside and to nothing. */
  const fenced = Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const { folder, from } = yield* runs
    const outside = yield* folderOf
    const away = `${outside}/away.ndjson`
    yield* Bundle.writeBundle(away, runOf("away", 1))
    yield* fs.writeFileString(`${outside}/cpu.cpuprofile`, "{}")
    yield* fs.symlink(away, `${folder}/link.ndjson`)
    yield* fs.symlink(outside, `${folder}/escape`)
    yield* fs.symlink(`${outside}/none.ndjson`, `${folder}/dangling.ndjson`)
    yield* fs.symlink(from, `${folder}/inside.ndjson`)
    return { folder, from, outside, away }
  })

  it.effect("refuses a path outside them, or one that leads out through a link, with 403", () =>
    Effect.gen(function*() {
      const path = yield* Path.Path
      const { away, folder, from, outside } = yield* fenced
      const get = yield* served({ from })
      const forbidden = [
        `/api/count?from=${q(away)}`,
        `/api/count?from=${q(`${folder}/link.ndjson`)}`,
        `/api/count?from=${q(`${folder}/escape/away.ndjson`)}`,
        `/api/count?from=${q(`${folder}/../${path.basename(outside)}/away.ndjson`)}`,
        `/api/count?from=${q(`${folder}/dangling.ndjson`)}`,
        `/api/count?log=${q(away)}`,
        `/api/logs?folder=${q(outside)}`,
        "/api/logs?folder=%2F",
        `/api/diff?before=${q(away)}&after=${q(from)}`,
        `/api/diff?before=${q(from)}&after=${q(away)}`,
        `/api/flamegraph?diff=${q(away)}`,
        `/api/flamegraph?cpu-profile=${q(`${outside}/cpu.cpuprofile`)}`,
        `/api/flamegraph?heapProfile=${q(`${outside}/cpu.cpuprofile`)}`,
        `/?from=${q(away)}`,
        `/?against=${q(away)}`,
        `/api/report?against=${q(`${folder}/link.ndjson`)}`,
        `/api/live?from=${q(away)}`
      ]
      for (const url of forbidden) {
        const response = yield* get(url)
        expect([url, response.status]).toEqual([url, 403])
        expect((yield* json(response)).title).toBe("Forbidden")
      }
      // A path with a NUL in it is no path.
      expect(status(yield* get("/api/count?from=a%00b"))).toBe(400)
      // A link that stays inside reads, an empty `from` is none (the run started on), and a run in Jaeger is no file.
      expect((yield* json(yield* get(`/api/count?from=${q(`${folder}/inside.ndjson`)}`))).matched).toBe(12)
      expect((yield* json(yield* get("/api/count?from="))).matched).toBe(12)
      expect((yield* json(yield* get("/api/report?from=&against="))).run).toBe("before")
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it("confines every field that names a path: a new text field must say whether it is one", () => {
    const texts = Array.dedupe(
      Array.flatMap(
        Questions.QUESTIONS,
        (question) =>
          Array.filterMap(
            Questions.fieldsOf(question),
            (f) => f.kind === "text" && f.choices === undefined ? Result.succeed(f.key) : Result.failVoid
          )
      )
    )
    const named = ["cache", "kind", "name", "span", "stage", "subsystem", "target", "trace", "unit"]
    expect(Array.sort(texts, Order.String)).toEqual(
      Array.sort([...Workbench.PATH_FIELDS, "out", ...named], Order.String)
    )
  })

  it.effect("reads under a folder given with --allow-dir, and under the span logs' folder", () =>
    Effect.gen(function*() {
      const { away, from, outside } = yield* fenced
      const get = yield* served({ from, allowDirs: [outside] })
      expect((yield* json(yield* get(`/api/count?from=${q(away)}`))).matched).toBe(12)
      const path = yield* Path.Path
      const roots = yield* Guard.rootsOf({ from })
      expect(roots).toContain(path.resolve(".cache/telemetry"))
      expect(roots).toContain(path.dirname(from))
    }).pipe(Effect.scoped, Effect.provide(Services)))
})

describe("the workbench answers only this machine (C2, H21)", () => {
  it.effect("takes a Host of this machine or its mirror on any port, and refuses any other", () =>
    Effect.gen(function*() {
      const { from } = yield* runs
      const get = yield* served({ from, allowHosts: ["Box.lan"] })
      const host = (name: string) => Effect.map(get("/api/questions", { host: name }), status)
      for (const name of ["localhost:3773", "127.0.0.1:1", "[::1]:8080", "dev-https.test:13773", "DEV-HTTPS.TEST"]) {
        expect([name, yield* host(name)]).toEqual([name, 200])
      }
      expect(yield* host("box.lan:9")).toBe(200)
      expect(yield* host("evil.example:3773")).toBe(403)
      expect(yield* host("localhost.evil.example")).toBe(403)
      expect(yield* host("a b")).toBe(400)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("refuses a request another site made, but follows a link from one", () =>
    Effect.gen(function*() {
      const { from } = yield* runs
      const get = yield* served({ from })
      const asked = (headers: Record<string, string>) => Effect.map(get("/api/questions", headers), status)
      expect(yield* asked({ origin: "https://dev-https.test:13773", "sec-fetch-site": "same-origin" })).toBe(200)
      expect(yield* asked({ origin: "http://localhost:5173", "sec-fetch-site": "same-site" })).toBe(200)
      expect(yield* asked({ origin: "https://evil.example" })).toBe(403)
      expect(yield* asked({ origin: "null" })).toBe(403)
      expect(yield* asked({ "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" }))
        .toBe(403)
      expect(yield* asked({ "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "script" }))
        .toBe(403)
      // A link followed from another page (the Mac's dev-url dashboard) shows the answer to its reader alone.
      expect(
        yield* asked({ "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" })
      ).toBe(200)
      expect(yield* asked({ "sec-fetch-site": "none", "sec-fetch-mode": "navigate" })).toBe(200)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("secures every answer: the page's policy, no frame, no sniffing, no referrer", () =>
    Effect.gen(function*() {
      const { from } = yield* runs
      const get = yield* served({ from })
      for (const response of [yield* get("/"), yield* get("/api/nothing"), yield* get("/", { host: "evil.example" })]) {
        expect(response.headers.get("content-security-policy")).toMatch(
          /^default-src 'none'; script-src 'sha256-[A-Za-z0-9+/]{43}='; .*; frame-ancestors 'none'$/
        )
        expect(response.headers.get("x-frame-options")).toBe("DENY")
        expect(response.headers.get("x-content-type-options")).toBe("nosniff")
        expect(response.headers.get("referrer-policy")).toBe("no-referrer")
      }
    }).pipe(Effect.scoped, Effect.provide(Services)))
})

describe("the page's script runs by its hash alone (H21)", () => {
  /** The SHA-256 of the text of the page's one script that runs, as CSP takes it. */
  const hashOf = (html: string) => {
    const [, after = ""] = String.split(html, "<script>")
    const [script] = String.split(after, "</script>")
    return `'sha256-${createHash("sha256").update(script, "utf8").digest("base64")}'`
  }
  const metaPolicy = (html: string) => /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? ""

  it.effect("in the standalone report and in the served page, by the hash of the script it holds", () =>
    Effect.gen(function*() {
      const report = yield* Page.render(Report.make(runOf("hashed", 1), { source: "hashed.ndjson" }))
      expect(metaPolicy(report)).toContain(`script-src ${hashOf(report)};`)
      expect(metaPolicy(report)).not.toContain("script-src 'unsafe-inline'")
      // The flamegraph's scoped style is put in at run time: style stays inline.
      expect(metaPolicy(report)).toContain("style-src 'unsafe-inline'")
      expect(metaPolicy(report)).toContain("connect-src 'none'")

      const { from } = yield* runs
      const page = yield* (yield* served({ from }))("/")
      const html = yield* text(page)
      expect(metaPolicy(html)).toContain(`script-src ${hashOf(html)};`)
      expect(page.headers.get("content-security-policy")).toBe(`${metaPolicy(html)}; frame-ancestors 'none'`)
    }).pipe(Effect.scoped, Effect.provide(Services)))
})

describe("the workbench's views keep the policy", () => {
  it.effect("ships an observed run's page with one script to run, its data inert, and no handler in its markup", () =>
    Effect.gen(function*() {
      const against = { source: "b", bundle: observedRun("after", 60) }
      const html = yield* Page.render(Report.make(observedRun("before"), { source: "a", against }))
      expect(String.split(html, "<script>")).toHaveLength(2)
      expect(String.split(html, "<script")).toHaveLength(3)
      const [markup] = String.split(html, `<script type="application/json"`)
      expect(markup).not.toMatch(/\son[a-z]+=|javascript:|<iframe|<object|<form/i)
      expect(html).not.toMatch(/(?:src|href)="(?!#)/)
    }))
})

describe("the workbench keeps the protocol (Priority 4, H23)", () => {
  it.effect("reads If-None-Match as RFC 9110 has it: * alone is any, and only quoted tags match", () =>
    Effect.gen(function*() {
      const { from } = yield* runs
      const get = yield* served({ from })
      const first = yield* get("/api/count")
      const etag = first.headers.get("etag") ?? ""
      const value = String.slice(1, -1)(etag)
      const held = (field: string) => Effect.map(get("/api/count", { "if-none-match": field }), status)
      expect(yield* held("*")).toBe(304)
      expect(yield* held(" * ")).toBe(304)
      expect(yield* held(`"*"`)).toBe(200)
      expect(yield* held(`"*", ${etag}`)).toBe(304)
      expect(yield* held(`W/${etag}`)).toBe(304)
      expect(yield* held(`"a,b", ${etag}`)).toBe(304)
      expect(yield* held(` , ${etag} ,`)).toBe(304)
      expect(yield* held(value)).toBe(200)
      expect(yield* held(`"${value}`)).toBe(200)
      expect(yield* held(`${etag} x`)).toBe(200)
      expect(yield* held(`*, ${etag}`)).toBe(200)
      expect(Workbench.noneMatch(`w/${etag}`, value)).toBe(false)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("tells a defect only on stderr: the answer is a 500 that says where to look", () =>
    Effect.gen(function*() {
      const { from } = yield* runs
      const get = yield* served({ from })
      const said = vi.spyOn(console, "error").mockImplementation(() => undefined)
      yield* Effect.addFinalizer(() => Effect.sync(() => said.mockRestore()))
      // The test's client dies at any request, as a bug would: Jaeger is asked of.
      const failed = yield* get("/api/count?from=jaeger%3Asvc")
      expect(failed.status).toBe(500)
      const problem = yield* json(failed)
      expect(problem).toMatchObject({ status: 500, title: "Internal Server Error" })
      expect(problem.detail).toBe("GET /api/count failed: the workbench's stderr says why")
      expect(Array.join(Array.map(said.mock.calls, (call) => Array.join(call, " ")), "\n")).toContain(
        "no network in a test"
      )
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("reads ?where=foo and ?by= as the command does", () =>
    Effect.gen(function*() {
      const { from } = yield* runs
      const get = yield* served({ from })
      for (const where of ["foo", "=x", "type%3D", ""]) {
        const refused = yield* get(`/api/wide?where=${where}`)
        expect([where, refused.status]).toEqual([where, 400])
        expect((yield* json(refused)).detail).toContain("expected key=value")
      }
      expect(status(yield* get("/api/wide?where=type%3Dx&where=law%3Da%3Db"))).toBe(200)
      // An empty list is no field: `name`, as `--by ""` is.
      expect((yield* json(yield* get("/api/count?by="))).groups[0].key).toEqual({ name: "effect-diagram/draw" })
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("answers a method a path does not take with 405 and what it takes", () =>
    Effect.gen(function*() {
      const { from } = yield* runs
      const ask = yield* servedWith({ from, otlpProxy: "http://127.0.0.1:9" })
      const allowed = (method: string, path: string) =>
        Effect.map(ask(path, { method }), (r) => [r.status, r.headers.get("allow")])
      expect(yield* allowed("POST", "/")).toEqual([405, "GET, HEAD"])
      expect(yield* allowed("DELETE", "/api/count?by=name")).toEqual([405, "GET, HEAD"])
      expect(yield* allowed("PUT", "/metrics")).toEqual([405, "GET, HEAD"])
      expect(yield* allowed("GET", "/otlp/v1/traces")).toEqual([405, "POST, OPTIONS"])
      expect(yield* allowed("POST", "/api/nothing")).toEqual([404, null])
      expect(yield* allowed("POST", "/elsewhere")).toEqual([404, null])
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("counts its answers on a counter that only goes up (an OpenMetrics counter)", () =>
    Effect.gen(function*() {
      const { from } = yield* runs
      yield* (yield* served({ from }))("/api/count")
      const answers = Array.filter(yield* Metric.snapshot, (s) => s.id === "effect_diagram_workbench_answers")
      expect(answers.length).toBeGreaterThan(0)
      expect(Observe.openMetrics(answers)).toContain("# TYPE effect_diagram_workbench_answers counter")
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("keeps one read of a run however a request spells its path", () =>
    Effect.gen(function*() {
      const path = yield* Path.Path
      const { folder, from } = yield* runs
      const { spans, tracer } = recording()
      // Started on the run by a relative path; asked of it by its absolute path, and through `.` and `..`. The clock
      // the requests keep reads by stands still, so no read is let go between them.
      const beside = Layer.mergeAll(Layer.succeed(Tracer.Tracer)(tracer), Layer.effect(Clock.Clock, TestClock.make()))
      const ask = yield* servedWith({ from: path.relative(path.resolve("."), from) }, beside)
      yield* ask("/api/count")
      yield* ask(`/api/count?from=${q(from)}`)
      yield* ask(`/api/count?from=${q(`${folder}/./../${path.basename(folder)}/before.ndjson`)}`)
      expect(Array.filter(spans, (s) => s.name === "effect-diagram/dev/bundle/read")).toHaveLength(1)
    }).pipe(Effect.scoped, Effect.provide(Services)))
})

/** A collector in this process: each request it takes, answered with an empty OTLP response. */
const collector = Effect.acquireRelease(
  Effect.promise(() => {
    const taken: Array<{ method: string; url: string; body: string; type: string }> = []
    const server = Http.createServer((request, response) => {
      const chunks: Array<Buffer> = []
      request.on("data", (chunk: Buffer) => chunks.push(chunk))
      request.on("end", () => {
        taken.push({
          method: request.method ?? "",
          url: request.url ?? "",
          body: Buffer.concat(chunks).toString("utf8"),
          type: request.headers["content-type"] ?? ""
        })
        response.writeHead(200, { "content-type": "application/json" }).end("{}")
      })
    })
    return new Promise<{ server: Http.Server; taken: typeof taken; url: string }>((resolve) =>
      server.listen(0, "127.0.0.1", () => {
        const address = server.address()
        const port = typeof address === "object" && address !== null ? address.port : 0
        resolve({ server, taken, url: `http://127.0.0.1:${port}` })
      })
    )
  }),
  ({ server }) => Effect.promise(() => new Promise<void>((resolve) => server.close(() => resolve())))
)

describe("the OTLP proxy (--otlp-proxy, H23)", () => {
  it.effect("proxies a browser's export to the collector, with CORS for this machine's origins", () =>
    Effect.gen(function*() {
      const { from } = yield* runs
      const { taken, url } = yield* collector
      const ask = yield* servedWith({ from, otlpProxy: url })
      const cross = { "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" }

      const preflight = yield* ask("/otlp/v1/traces", {
        method: "OPTIONS",
        headers: {
          ...cross,
          origin: "https://dev-https.test:15173",
          "access-control-request-method": "POST",
          "access-control-request-headers": "content-type"
        }
      })
      expect(preflight.status).toBe(204)
      expect(preflight.headers.get("access-control-allow-origin")).toBe("https://dev-https.test:15173")
      expect(preflight.headers.get("access-control-allow-methods")).toBe("POST")
      expect(preflight.headers.get("access-control-allow-headers")).toBe("content-type")

      const body = `{"resourceSpans":[]}`
      const exported = yield* ask("/otlp/v1/traces", {
        method: "POST",
        headers: { ...cross, origin: "http://localhost:5173", "content-type": "application/json" },
        body
      })
      expect(exported.status).toBe(200)
      expect(exported.headers.get("access-control-allow-origin")).toBe("http://localhost:5173")
      expect(taken).toEqual([{ method: "POST", url: "/v1/traces", body, type: "application/json" }])

      const refused = yield* ask("/otlp/v1/logs", {
        method: "OPTIONS",
        headers: { ...cross, origin: "https://evil.example", "access-control-request-method": "POST" }
      })
      expect(refused.status).toBe(403)
      expect(taken).toHaveLength(1)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("makes no server span for /metrics, /api/live or /otlp, and one for the rest", () =>
    Effect.gen(function*() {
      const { from } = yield* runs
      const { url } = yield* collector
      const { spans, tracer } = recording()
      const ask = yield* servedWith({ from, otlpProxy: url }, Layer.succeed(Tracer.Tracer)(tracer))
      yield* ask("/metrics")
      yield* ask("/otlp/v1/metrics", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
      yield* ask("/metrics?format=x")
      const live = yield* ask("/api/live?at=start")
      yield* Effect.promise(() => live.body?.cancel() ?? Promise.resolve())
      yield* ask("/api/questions")
      const served = Array.filter(spans, (s) => s.kind === "server")
      expect(Array.map(served, (s) => s.attributes.get("url.path"))).toEqual(["/api/questions"])
    }).pipe(Effect.scoped, Effect.provide(Services)))
})
