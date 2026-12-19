/**
 * `effect-diagram dev viz`: the workbench, a local HTTP server over a run, and the page it serves
 * (`./workbench/page.ts`); or, under `--html <file>`, that page written once as a standalone report.
 *
 *   GET  /                      the page, the run's report inlined (`?from=`, `?against=` for another run); a live
 *                               bundle's page says where its tail starts (`<body data-live-at="<bytes>">`)
 *   GET  /api/questions         every question: its name, what it answers, what it writes, its MCP tools, its fields'
 *                               JSON Schema
 *   GET  /api/report            the page's report as JSON
 *   GET  /api/<question>        a question's answer as JSON, its fields as query parameters (`?from=..&limit=5`);
 *                               `repro`'s zip as a download (`application/zip`)
 *   GET  /api/live              a bundle being written, tailed as Server-Sent Events (`./workbench/live.ts`)
 *   GET  /metrics               the process's metrics as Prometheus text (`PrometheusMetrics.layerHttp`)
 *   POST /otlp/v1/<signal>      to a collector, under `--otlp-proxy <url>` (`OtlpProxy`), for a browser's exports, with
 *                               CORS for this machine's origins (`OPTIONS` preflights)
 *
 * The questions are the ones the command and MCP ask (`./questions.ts`), so the three answer alike, but a `GET` never
 * writes a file: `out` is refused (400), and `repro` answers with its zip rather than writing it. Every JSON answer and
 * the page carry a strong ETag (the SHA-256 of the body) and answer a matching `If-None-Match` with 304. A question that
 * cannot be answered is an RFC 9457 problem (`application/problem+json`): 400 for its input, 403 for a path outside the
 * folders the workbench may read, 404 for its source or an unknown question, 405 for a method a path does not take, 500
 * for what could not be written or failed (said on stderr, not in the answer). A source read is kept two seconds, so
 * the page and its questions read a large bundle once.
 *
 * The server binds 127.0.0.1, on `--port` (0: any free port, printed), and answers only requests addressed to this
 * machine or the Mac's mirror of it and made from them (`./workbench/guard.ts`); `--allow-host` and `--allow-dir` widen
 * what it answers to and what it may read. A server span is made for no request to `/metrics`, `/api/live` or `/otlp`.
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as BunHttpServer from "@effect/platform-bun/BunHttpServer"
import * as Array from "effect/Array"
import * as Cache from "effect/Cache"
import * as Cause from "effect/Cause"
import * as CliError from "effect/cli/CliError"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as Digest from "effect/crypto/Digest"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Etag from "effect/http/Etag"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Headers from "effect/http/Headers"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpMiddleware from "effect/http/HttpMiddleware"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Metric from "effect/Metric"
import * as NetAddress from "effect/net/NetAddress"
import * as Number from "effect/Number"
import * as OtlpProxy from "effect/observability/OtlpProxy"
import * as PrometheusMetrics from "effect/observability/PrometheusMetrics"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Questions from "./questions.ts"
import * as Guard from "./workbench/guard.ts"
import * as Live from "./workbench/live.ts"
import * as Page from "./workbench/page.ts"
import * as Report from "./workbench/report.ts"
import { isRemote } from "./workbench/source.ts"

/** What the workbench serves: the run a request names none of, a second run to compare it with, and what it allows. */
export interface Options {
  /** The run's source; the latest under `.cache/telemetry` unless given (read again on each request). */
  readonly from?: string | undefined
  /** A second run, for the page's A/B view and `diff`'s `after`. */
  readonly against?: string | undefined
  /** A collector to proxy OTLP to, under `/otlp`. */
  readonly otlpProxy?: string | undefined
  /** Folders a request may name paths in beyond the span logs' and the runs' own (`--allow-dir`). */
  readonly allowDirs?: ReadonlyArray<string> | undefined
  /** Host names a request may be addressed to beyond this machine's and the Mac mirror's (`--allow-host`). */
  readonly allowHosts?: ReadonlyArray<string> | undefined
}

/** What the workbench needs: what the questions need, and a digest for its ETags. */
export type Services = Questions.Services | Digest.Digest

// ── Answers: JSON with an ETag, or a problem ─────────────────────────────────────────────────────────────────────────

const { problem } = Guard

/** The status a question that could not be answered is told with. */
const statusOf = (e: Questions.Unanswered): number =>
  e.reason === "input" ? 400 : e.reason === "source" ? 404 : e.reason === "output" ? 500 : 422

const encoder = new TextEncoder()

/** One member of an `If-None-Match` list: an entity tag (`"<opaque>"` or `W/"<opaque>"`), or none (an empty element). */
const MEMBER = /[\t ]*(?:(?:W\/)?"([\x21\x23-\x7e\x80-\xff]*)")?[\t ]*(,|$)/y

/** The opaque values of the entity tags an `If-None-Match` lists (RFC 9110 §8.8.3); none when it is no such list. */
const tagsIn = (field: string): ReadonlyArray<string> | undefined => {
  const tags: Array<string> = []
  for (let at = 0;; at = MEMBER.lastIndex) {
    MEMBER.lastIndex = at
    const member = MEMBER.exec(field)
    if (member === null) return undefined
    if (member[1] !== undefined) tags.push(member[1])
    if (member[2] === "") return tags
  }
}

/**
 * Whether an `If-None-Match` holds the current entity tag (RFC 9110 §13.1.2): `*` alone holds any; otherwise a member
 * of its list does, by weak comparison (`W/` or not). A field that is no list of entity tags holds none, and `"*"` is
 * the tag whose value is `*`, not any.
 */
export const noneMatch = (field: string, value: string): boolean => {
  const trimmed = String.trim(field)
  return trimmed === "*" || Array.contains(tagsIn(trimmed) ?? [], value)
}

/** A body with a strong ETag of its SHA-256, or a 304 with none when the request already holds it. */
const etagged = Effect.fn("effect-diagram/dev/workbench/etagged")(function*(body: string, contentType: string) {
  const request = yield* HttpServerRequest.HttpServerRequest
  const digest = yield* Digest.Digest
  const value = yield* digest.digestHex(Digest.sha256, encoder.encode(body))
  const headers = { etag: Etag.toString({ _tag: "Strong", value }), "cache-control": "no-cache" }
  const held = Headers.get(request.headers, "if-none-match")
  return Option.isSome(held) && noneMatch(held.value, value)
    ? HttpServerResponse.empty({ status: 304, headers })
    : HttpServerResponse.text(body, { contentType, headers })
})

const jsonText = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))
const reportText = Schema.encodeEffect(Schema.fromJsonString(Report.Report))

const answered = Metric.counter("effect_diagram_workbench_answers", {
  description: "The workbench's answers, by question and outcome.",
  incremental: true
})

const counted = (question: string, outcome: string) =>
  Metric.update(Metric.withAttributes(answered, { question, outcome }), 1)

type Failure = Questions.Unanswered | Guard.Refused

/**
 * A handler whose failures are problems: an unanswered question's status, a refused request's, and a defect a 500 that
 * says nothing of it but that it happened, what it was told on stderr.
 */
const orProblem = <R>(
  handler: Effect.Effect<HttpServerResponse.HttpServerResponse, Failure, R>
): Effect.Effect<HttpServerResponse.HttpServerResponse, never, R | HttpServerRequest.HttpServerRequest> =>
  handler.pipe(
    Effect.catchTags({
      Unanswered: (e) => Effect.succeed(problem(statusOf(e), e.message)),
      Refused: (e) => Effect.succeed(problem(e.status, e.message))
    }),
    Effect.catchDefect((defect) =>
      Effect.gen(function*() {
        const request = yield* HttpServerRequest.HttpServerRequest
        yield* Console.error(`workbench: ${request.method} ${request.url} failed:\n${Cause.pretty(Cause.die(defect))}`)
        return problem(500, `${request.method} ${Guard.pathOf(request.url)} failed: the workbench's stderr says why`)
      })
    )
  )

// ── Requests ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A record's pair as the command takes one (`Flag.KeyValuePair`): `key=value`, neither empty. */
const PAIR = /^([^=]+)=([\s\S]+)$/

/**
 * A field's value from its query parameter's: what does not read is left as text, for the Schema to say why; a record's
 * pair that is not `key=value` (`?where=foo`) is refused as the command refuses it.
 */
const valueOf = (
  field: Questions.Field,
  values: ReadonlyArray<string>
): Effect.Effect<unknown, Questions.Unanswered> => {
  const last = values[values.length - 1] ?? ""
  switch (field.kind) {
    case "number":
      return Effect.succeed(Option.getOrElse(Number.parse(last), () => last))
    case "boolean":
      return Effect.succeed(
        last === "" || last === "true" || last === "1" ? true : last === "false" || last === "0" ? false : last
      )
    case "record": {
      const wrong = Array.findFirst(values, (pair) => !PAIR.test(pair))
      if (Option.isSome(wrong)) {
        const message = `${field.key}: expected key=value, both given, got ${wrong.value}`
        return Effect.fail(new Questions.Unanswered({ message, reason: "input" }))
      }
      return Effect.succeed(Record.fromEntries(Array.map(values, (pair) => {
        const [, key = "", value = ""] = PAIR.exec(pair) ?? []
        return [key, value] as const
      })))
    }
    case "list":
      return Effect.succeed(Array.flatMap(values, (v) => Array.filter(String.split(v, ","), String.isNonEmpty)))
    case "text":
      return Effect.succeed(last)
  }
}

/** The fields that name a run to read: a file, a folder, or a run in Jaeger. */
const SOURCES: ReadonlyArray<string> = ["from", "log", "diff", "before", "after"]

/** The fields that name a file or a folder to read, and nothing else. */
const FILES: ReadonlyArray<string> = ["folder", "cpuProfile", "heapProfile"]

/** Every field a question reads a path of, each confined to the folders the workbench may read (`Guard.confine`). */
export const PATH_FIELDS: ReadonlyArray<string> = [...SOURCES, ...FILES]

/**
 * A question's input from a query: each field from its parameter (`minMs` or `min-ms`), a path confined to `roots`
 * and left out when empty, `out` refused (a `GET` writes no file); and the runs the workbench was started on where the
 * query names none: `from`, and `before` and `after` for `diff`.
 */
export const inputOf = Effect.fn("effect-diagram/dev/workbench/inputOf")(function*(
  q: Questions.Question,
  params: Guard.Params,
  options: Options,
  roots: ReadonlyArray<string>
) {
  if (q.writes !== "never" && Guard.single(params, "out") !== undefined) {
    return yield* new Guard.Refused({
      status: 400,
      message: `${q.name}: out writes a file, which the workbench does not do: ask without it for the answer itself, ` +
        `or ask the command (effect-diagram dev ${q.name} --out <file>)`
    })
  }
  const fields = Questions.fieldsOf(q)
  const input: Record<string, unknown> = {}
  for (const field of fields) {
    const values = Guard.valuesOf(params, field.key)
    if (values.length === 0 || field.key === "out") continue
    if (!Array.contains(PATH_FIELDS, field.key)) {
      input[field.key] = yield* valueOf(field, values)
      continue
    }
    const file = yield* Guard.pathParam(params, field.key, roots, Array.contains(SOURCES, field.key))
    if (file !== undefined) input[field.key] = file
  }
  const has = (key: string) => Array.some(fields, (f) => f.key === key)
  const defaults: ReadonlyArray<readonly [string, string | undefined]> = [
    ["from", input["log"] === undefined ? options.from : undefined],
    ["before", options.from],
    ["after", options.against]
  ]
  for (const [key, value] of defaults) {
    if (has(key) && input[key] === undefined && value !== undefined) input[key] = value
  }
  return input
})

// ── The routes ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A source's read kept this long, so a page and the questions it asks read a bundle once. */
const KEPT = Duration.seconds(2)

/** Whether a source is a bundle being written, which the page tails. */
const isLive = (source: string): boolean => !isRemote(source) && String.endsWith(".ndjson")(source)

/** A source's read, and for a bundle being written its length when it was read (`data-live-at`). */
interface Sized {
  readonly bundle: Observe.TraceBundle
  readonly size: number | undefined
}

/** A source read, its length taken first: what was read holds at least that much, so a tail from it misses nothing. */
const readSized = (source: string) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const info = isLive(source) ? Option.getOrUndefined(yield* Effect.option(fs.stat(source))) : undefined
    const sized: Sized = {
      size: info === undefined ? undefined : globalThis.Number(info.size),
      bundle: yield* Questions.readSource(source)
    }
    return sized
  })

type Look = (source: string) => Effect.Effect<Sized, Questions.Unanswered, Questions.Services>

/** A run's report, and a second's beside it when asked; for a live bundle, the length its report was read from. */
const reportOf = Effect.fn("effect-diagram/dev/workbench/reportOf")(
  function*(params: Guard.Params, options: Options, roots: ReadonlyArray<string>, look: Look) {
    const source = yield* Questions.sourceOf((yield* Guard.pathParam(params, "from", roots, true)) ?? options.from)
    const other = (yield* Guard.pathParam(params, "against", roots, true)) ?? options.against
    const { bundle, size } = yield* look(source)
    const against = other === undefined ? undefined : { source: other, bundle: yield* Questions.load(other) }
    const live = isLive(source)
    return { report: Report.make(bundle, { source, against, served: true, live }), liveAt: live ? size : undefined }
  }
)

/**
 * What a question that always writes a file answers with over `GET` instead: the file's bytes, which the browser
 * saves, and its name. Nothing is written here.
 */
const DOWNLOADS: Readonly<Record<string, typeof Questions.reproOf>> = { repro: Questions.reproOf }

/** A question that always writes a file, answered with the file as a download (`DOWNLOADS`), or refused. */
const download = (q: Questions.Question, input: Record<string, unknown>) => {
  const made = DOWNLOADS[q.name]
  if (made === undefined) {
    const message =
      `${q.name} writes a file, which the workbench does not do: ask the command (effect-diagram dev ${q.name})`
    return Effect.fail(new Guard.Refused({ status: 400, message }))
  }
  const from = input["from"]
  return Effect.map(
    made(typeof from === "string" ? from : undefined),
    (file) =>
      HttpServerResponse.uint8Array(file.zip, {
        contentType: "application/zip",
        headers: { "content-disposition": `attachment; filename="${file.name}"`, "cache-control": "no-store" }
      })
  )
}

/** The route of `/api/<question>`. */
const ask = (options: Options, roots: ReadonlyArray<string>) =>
  Effect.gen(function*() {
    const name = (yield* HttpRouter.params)["name"] ?? ""
    const q = Questions.questionNamed(name)
    if (q === undefined) return problem(404, `no question ${name}: GET /api/questions lists them`)
    const params = yield* HttpServerRequest.ParsedSearchParams
    const answer = yield* Effect.gen(function*() {
      const input = yield* inputOf(q, params, options, roots)
      if (q.writes === "always") return yield* download(q, input)
      return yield* q.answer(input)
    }).pipe(
      Effect.tapErrorTag("Refused", () => counted(name, "refused")),
      Effect.tapErrorTag("Unanswered", (e) => counted(name, e.reason ?? "unanswered"))
    )
    yield* counted(name, "answered")
    if (HttpServerResponse.isHttpServerResponse(answer)) return answer
    return yield* etagged(yield* Effect.orDie(jsonText(answer.json)), "application/json")
  })

/** Every question as `/api/questions` lists it. */
const listing = Array.map(Questions.QUESTIONS, (q) => ({
  name: q.name,
  description: q.description,
  route: `/api/${q.name}`,
  writes: q.writes,
  tools: Questions.toolNames(q),
  parameters: q.parameters
}))

/** The OTLP signals the proxy takes, each at `/otlp/v1/<signal>`. */
const SIGNALS = ["traces", "logs", "metrics"] as const

/** The methods a path takes, for a 405 that says which: none for a path the workbench does not have. */
const methodsAt = (path: string, otlp: boolean): ReadonlyArray<string> => {
  const pages = ["/", "/api/questions", "/api/report", "/api/live", "/metrics"]
  if (Array.contains(pages, path)) return ["GET", "HEAD"]
  if (String.startsWith("/api/")(path) && Questions.questionNamed(String.slice(5)(path)) !== undefined) {
    return ["GET", "HEAD"]
  }
  return otlp && Array.some(SIGNALS, (signal) => path === `/otlp/v1/${signal}`) ? ["POST", "OPTIONS"] : []
}

/** What no route answers: a 405 that says what the path takes, or a 404. */
const elsewhere = (otlp: boolean) => (request: HttpServerRequest.HttpServerRequest) => {
  const path = Guard.pathOf(request.url)
  const methods = Array.join(methodsAt(path, otlp), ", ")
  return Effect.succeed(
    methods === ""
      ? problem(404, `nothing at ${request.method} ${path}: GET / for the page, /api/questions`)
      : HttpServerResponse.setHeader(problem(405, `${path} takes ${methods}, not ${request.method}`), "allow", methods)
  )
}

/** The workbench's routes, each given the services the router was made with and a reader that keeps a read a moment. */
const routes = (options: Options) =>
  HttpRouter.use(
    Effect.fn("effect-diagram/dev/workbench/routes")(function*(router) {
      const services = Context.pick(FileSystem.FileSystem, Path.Path, HttpClient.HttpClient, Digest.Digest)(
        yield* Effect.context<Services>()
      )
      const path = yield* Path.Path
      const roots = yield* Guard.rootsOf(options)
      const reads = yield* Cache.makeWith(readSized, {
        capacity: 8,
        timeToLive: (exit) => (Exit.isSuccess(exit) ? KEPT : Duration.zero)
      })
      // One entry a run, however a request spells its path.
      const look: Look = (source) => Cache.get(reads, isRemote(source) ? source : path.resolve(source))
      const read: Questions.Read = (source) => Effect.map(look(source), (sized) => sized.bundle)
      const served = <R>(handler: Effect.Effect<HttpServerResponse.HttpServerResponse, Failure, R>) =>
        orProblem(handler).pipe(Effect.provideService(Questions.Reader, read), Effect.provideContext(services))
      yield* router.add(
        "GET",
        "/",
        served(Effect.gen(function*() {
          const { liveAt, report } = yield* reportOf(yield* HttpServerRequest.ParsedSearchParams, options, roots, look)
          return yield* etagged(yield* Page.render(report, { liveAt }), "text/html; charset=utf-8")
        }))
      )
      yield* router.add(
        "GET",
        "/api/questions",
        served(Effect.flatMap(Effect.orDie(jsonText(listing)), (body) => etagged(body, "application/json")))
      )
      yield* router.add(
        "GET",
        "/api/report",
        served(Effect.gen(function*() {
          const { report } = yield* reportOf(yield* HttpServerRequest.ParsedSearchParams, options, roots, look)
          return yield* etagged(yield* Effect.orDie(reportText(report)), "application/json")
        }))
      )
      yield* router.add("GET", "/api/live", served(Live.route(options.from, roots)))
      yield* router.add("GET", "/api/:name", served(ask(options, roots)))
      yield* router.add("*", "*", elsewhere(options.otlpProxy !== undefined))
    })
  )

/**
 * The OTLP proxy's routes: `POST /otlp/v1/<signal>` to the collector at `url` (`OtlpProxy.make`), and CORS for the
 * origins of this machine and its mirror, a preflight (`OPTIONS`) answered, so a page served elsewhere may export here.
 */
const otlpProxy = (url: string, hosts: ReadonlyArray<string>) =>
  HttpRouter.use(
    Effect.fn("effect-diagram/dev/workbench/otlpProxy")(function*(router) {
      const handlers = yield* OtlpProxy.make({ baseUrl: url })
      const cors = HttpMiddleware.cors({
        allowedOrigins: Guard.isAllowedOrigin(hosts),
        allowedMethods: ["POST"],
        maxAge: 600
      })
      for (const signal of SIGNALS) {
        yield* router.add("POST", `/otlp/v1/${signal}`, cors(handlers[signal]))
        yield* router.add("OPTIONS", `/otlp/v1/${signal}`, cors(handlers[signal]))
      }
    })
  ).pipe(Layer.provide(FetchHttpClient.layer))

/**
 * No server span for what would only fill a trace: `/metrics` scraped, `/api/live` held open, and `/otlp` (whose spans
 * would be exported through it again).
 */
const untraced = Layer.succeed(HttpMiddleware.TracerDisabledWhen)((request) => {
  const path = Guard.pathOf(request.url)
  return path === "/metrics" || path === "/api/live" || String.startsWith("/otlp/")(path)
})

/**
 * The workbench as routes on a router: the page, the API, the live tail and `/metrics`, and the OTLP proxy when
 * asked, behind the guard (`./workbench/guard.ts`). What it needs it takes when it is built.
 */
export const layer = (options: Options): Layer.Layer<never, never, HttpRouter.HttpRouter | Services> => {
  const hosts = Guard.hostsOf(options.allowHosts)
  const cors = options.otlpProxy === undefined ? () => false : String.startsWith("/otlp/")
  return Layer.mergeAll(
    routes(options),
    PrometheusMetrics.layerHttp(),
    Guard.layerGuard(hosts, cors),
    untraced,
    options.otlpProxy === undefined ? Layer.empty : otlpProxy(options.otlpProxy, hosts)
  )
}

// ── The command ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Where a local port is on the Mac (`dev-url`, which mirrors this host's ports to it): its URL, or why it has none (a
 * port past the mirrored range, as `--port 0` may pick); nothing where there is no `dev-url`.
 */
const onTheMac = (port: number) =>
  Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const child = yield* spawner.spawn(ChildProcess.make("dev-url", [`${port}`], { stdin: "ignore" }))
    const [out, err] = yield* Effect.all(
      [Stream.mkString(Stream.decodeText(child.stdout)), Stream.mkString(Stream.decodeText(child.stderr))],
      { concurrency: 2 }
    )
    const url = String.trim(out)
    return String.startsWith("http")(url) ? Option.some(`on the Mac: ${url}`) : Option.some(String.trim(err))
  }).pipe(
    Effect.scoped,
    Effect.map(Option.filter(String.isNonEmpty)),
    Effect.orElseSucceed(() => Option.none<string>())
  )

/** Says where the workbench is, once it listens. */
const announce = Layer.effectDiscard(Effect.gen(function*() {
  const server = yield* HttpServer.HttpServer
  yield* Console.log(`workbench: ${HttpServer.formatAddress(server.address)}/`)
  if (NetAddress.isUnixPathAddress(server.address)) return
  const mac = yield* onTheMac(server.address.port)
  if (Option.isSome(mac)) yield* Console.log(mac.value)
}))

/** The page of a run written to `file` as a standalone report (its folder made): every slice inlined, no server needed. */
export const writeReport = Effect.fn("effect-diagram/dev/workbench/writeReport")(
  function*(file: string, options: Options) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const source = yield* Questions.sourceOf(options.from)
    const bundle = yield* Questions.load(source)
    const against = options.against === undefined
      ? undefined
      : { source: options.against, bundle: yield* Questions.load(options.against) }
    const html = yield* Page.render(Report.make(bundle, { source, against }))
    const target = path.resolve(file)
    yield* Effect.mapError(
      Effect.andThen(fs.makeDirectory(path.dirname(target), { recursive: true }), fs.writeFileString(target, html)),
      (e) => new Questions.Unanswered({ message: `could not write ${target}: ${e.message}`, reason: "output" })
    )
    yield* Console.log(`wrote ${target}`)
  }
)

const said = (e: Questions.Unanswered): CliError.UserError =>
  new CliError.UserError({ cause: e, userMessage: e.message })

const optionalText = (name: string, description: string) =>
  Flag.optional(Flag.withDescription(Flag.String(name), description))

const repeatedText = (name: string, description: string) =>
  Flag.atLeast(Flag.withDescription(Flag.String(name), description), 0)

/**
 * How long the server waits for the requests in flight when it is stopped (Ctrl+C) before it ends them: a live tail
 * never ends of itself, and Bun's own wait is 20 seconds.
 */
const SHUTDOWN = Duration.seconds(1)

/** `dev viz`: the workbench served until interrupted, or its page written as a report. */
export const command = Command.make("viz", {
  from: optionalText("from", "The run: a bundle, a span log or a folder of them (the latest unless given)."),
  against: optionalText("against", "A second run, for the A/B view: its distributions, flamegraph and report diff."),
  port: Flag.withDefault(Flag.withDescription(Flag.Int("port"), "The port to serve on (0: any free one)."), 0),
  html: optionalText("html", "Write the page to this file as a standalone report, and serve nothing."),
  otlpProxy: optionalText("otlp-proxy", "A collector to proxy OTLP to under /otlp/v1/<signal>, for a browser."),
  allowDir: repeatedText(
    "allow-dir",
    "A folder requests may name runs and files in, beyond the span logs' and those of --from and --against (repeat)."
  ),
  allowHost: repeatedText(
    "allow-host",
    "A host name requests may be addressed to, beyond localhost, 127.0.0.1, [::1] and dev-https.test (repeat)."
  )
}, (given): Effect.Effect<void, CliError.UserError, Questions.Services> => {
  const options: Options = {
    from: Option.getOrUndefined(given.from),
    against: Option.getOrUndefined(given.against),
    otlpProxy: Option.getOrUndefined(given.otlpProxy),
    allowDirs: given.allowDir,
    allowHosts: given.allowHost
  }
  if (Option.isSome(given.html)) {
    return writeReport(given.html.value, options).pipe(Effect.mapError(said))
  }
  const server = BunHttpServer.layer({ hostname: "127.0.0.1", port: given.port, gracefulShutdownTimeout: SHUTDOWN })
  return Layer.launch(
    announce.pipe(
      Layer.provideMerge(HttpRouter.serve(layer(options), { disableLogger: true, disableListenLog: true })),
      Layer.provide([server, Digest.layerWebCrypto])
    )
  ).pipe(
    Effect.catchTag(
      "ServeError",
      (e) => Effect.fail(new CliError.UserError({ cause: e, userMessage: `cannot serve: ${e.message}` }))
    )
  )
}).pipe(
  Command.withDescription(
    "The workbench in a browser: a run's passes scrubbed box by box with their moves and detour rays, any mark's " +
      "slice, the match-stats and cache leaderboards, the critical path, the flamegraph, an A/B view of two runs, " +
      "and a live tail of a bundle being written; its API answers every question as JSON. It answers only this " +
      "machine (and the Mac's mirror of it), and reads only under the span logs' folder and the runs' own. `--html` " +
      "writes the page as one standalone file instead."
  )
)
