/**
 * `effect-diagram dev viz`: the workbench, a local HTTP server over a run, and the page it serves
 * (`./workbench/page.ts`); or, under `--html <file>`, that page written once as a standalone report.
 *
 *   GET  /                      the page, the run's report inlined (`?from=`, `?against=` for another run)
 *   GET  /api/questions         every question: its name, what it answers, its MCP tools, its fields' JSON Schema
 *   GET  /api/report            the page's report as JSON
 *   GET  /api/<question>        a question's answer as JSON, its fields as query parameters (`?from=..&limit=5`)
 *   GET  /api/live              a bundle being written, tailed as Server-Sent Events (`?from=<file.ndjson>`)
 *   GET  /metrics               the process's metrics as Prometheus text (`PrometheusMetrics.layerHttp`)
 *   POST /otlp/v1/<signal>      to a collector, under `--otlp-proxy <url>` (`OtlpProxy`), for a browser's exports
 *
 * The questions are the ones the command and MCP ask (`./questions.ts`), so the three answer alike. Every JSON answer
 * and the page carry a strong ETag (the SHA-256 of the body) and answer a matching `If-None-Match` with 304. A question
 * that cannot be answered is an RFC 9457 problem (`application/problem+json`): 400 for its input, 404 for its source
 * or an unknown question, 500 for what could not be written. A source read is kept two seconds, so the page and its
 * questions read a large bundle once. The server binds `localhost`, on `--port` (0: any free port, printed).
 */
import * as Observe from "@effect-diagram/doc/Observe"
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
import * as Sse from "effect/encoding/Sse"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Etag from "effect/http/Etag"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Headers from "effect/http/Headers"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as ProblemDetails from "effect/http/ProblemDetails"
import * as Layer from "effect/Layer"
import * as Metric from "effect/Metric"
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
import * as Page from "./workbench/page.ts"
import * as Report from "./workbench/report.ts"

/** What the workbench serves: the run a request names none of, and a second run to compare it with. */
export interface Options {
  /** The run's source; the latest under `.cache/telemetry` unless given (read again on each request). */
  readonly from?: string | undefined
  /** A second run, for the page's A/B view and `diff`'s `after`. */
  readonly against?: string | undefined
  /** A collector to proxy OTLP to, under `/otlp`. */
  readonly otlpProxy?: string | undefined
}

/** What the workbench needs: what the questions need, and a digest for its ETags. */
export type Services = Questions.Services | Digest.Digest

// ── Answers: JSON with an ETag, or a problem ─────────────────────────────────────────────────────────────────────────

const TITLES: Readonly<Record<number, string>> = {
  400: "Bad Request",
  404: "Not Found",
  422: "Unprocessable Content",
  500: "Internal Server Error"
}

/** An RFC 9457 problem: its status, its title, and what went wrong. */
const problem = (status: number, detail: string) =>
  ProblemDetails.toResponse({ type: ProblemDetails.blankType, status, title: TITLES[status] ?? "", detail })

/** The status a question that could not be answered is told with. */
const statusOf = (e: Questions.Unanswered): number =>
  e.reason === "input" ? 400 : e.reason === "source" ? 404 : e.reason === "output" ? 500 : 422

const encoder = new TextEncoder()

/** The entity tags an `If-None-Match` names, each's opaque value (a weak one's too: the comparison is weak). */
const tagsIn = (header: string): ReadonlyArray<string> =>
  Array.map(
    Array.filter(Array.map(String.split(header, ","), String.trim), String.isNonEmpty),
    (tag) => String.replace(String.startsWith("W/")(tag) ? String.slice(2)(tag) : tag, /^"|"$/g, "")
  )

/** A body with a strong ETag of its SHA-256, or a 304 with none when the request already holds it. */
const etagged = Effect.fn("effect-diagram/dev/workbench/etagged")(function*(body: string, contentType: string) {
  const request = yield* HttpServerRequest.HttpServerRequest
  const digest = yield* Digest.Digest
  const value = yield* digest.digestHex(Digest.sha256, encoder.encode(body))
  const headers = { etag: Etag.toString({ _tag: "Strong", value }), "cache-control": "no-cache" }
  const held = Option.getOrElse(Headers.get(request.headers, "if-none-match"), () => "")
  const fresh = Array.some(tagsIn(held), (tag) => tag === "*" || tag === value)
  return fresh
    ? HttpServerResponse.empty({ status: 304, headers })
    : HttpServerResponse.text(body, { contentType, headers })
})

const jsonText = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))
const reportText = Schema.encodeEffect(Schema.fromJsonString(Report.Report))

const answered = Metric.counter("effect_diagram_workbench_answers", {
  description: "The workbench's answers, by question and outcome."
})

const counted = (question: string, outcome: string) =>
  Metric.update(Metric.withAttributes(answered, { question, outcome }), 1)

/** A handler whose failures are problems: an unanswered question's status, a defect a 500. */
const orProblem = <R>(
  handler: Effect.Effect<HttpServerResponse.HttpServerResponse, Questions.Unanswered, R>
): Effect.Effect<HttpServerResponse.HttpServerResponse, never, R> =>
  handler.pipe(
    Effect.catchTag("Unanswered", (e) => Effect.succeed(problem(statusOf(e), e.message))),
    Effect.catchDefect((defect) => Effect.succeed(problem(500, Cause.pretty(Cause.die(defect)))))
  )

// ── Requests ─────────────────────────────────────────────────────────────────────────────────────────────────────────

type Params = Readonly<Record<string, string | ReadonlyArray<string>>>

/** A query parameter's values, given once or many times. */
const valuesOf = (params: Params, key: string): ReadonlyArray<string> => {
  const given = params[key] ?? params[String.kebabCase(key)]
  return given === undefined ? [] : typeof given === "string" ? [given] : given
}

/** A query parameter's last value. */
const single = (params: Params, key: string): string | undefined =>
  Option.getOrUndefined(Array.last(valuesOf(params, key)))

/** A field's value from its query parameter's: what does not read is left as text, for the Schema to say why. */
const valueOf = (field: Questions.Field, values: ReadonlyArray<string>): unknown => {
  const last = values[values.length - 1] ?? ""
  switch (field.kind) {
    case "number":
      return Option.getOrElse(Number.parse(last), () => last)
    case "boolean":
      return last === "" || last === "true" || last === "1" ? true : last === "false" || last === "0" ? false : last
    case "record":
      return Record.fromEntries(Array.map(values, (pair) => {
        const at = Option.getOrElse(String.indexOf(pair, "="), () => pair.length)
        return [String.slice(0, at)(pair), String.slice(at + 1)(pair)] as const
      }))
    case "list":
      return Array.flatMap(values, (v) => Array.filter(String.split(v, ","), String.isNonEmpty))
    case "text":
      return last
  }
}

/**
 * A question's input from a query: each field from its parameter (`minMs` or `min-ms`), and the runs the workbench was
 * started on where the query names none: `from`, and `before` and `after` for `diff`.
 */
export const inputOf = (q: Questions.Question, params: Params, options: Options): Record<string, unknown> => {
  const fields = Questions.fieldsOf(q)
  const input: Record<string, unknown> = Record.fromEntries(Array.flatMap(fields, (field) => {
    const values = valuesOf(params, field.key)
    return values.length === 0 ? [] : [[field.key, valueOf(field, values)] as const]
  }))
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
}

// ── The routes ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A source's read kept this long, so a page and the questions it asks read a bundle once. */
const KEPT = Duration.seconds(2)

/** How often a live tail looks for more of its bundle, and how many looks with nothing pass before a keep-alive. */
const POLL = Duration.millis(250)
const IDLE = 60

/** The longest line a live tail waits for the end of: a longer one is dropped. */
const LINE = 4 * 1024 * 1024

/** A bundle's lines from `offset` on, as Server-Sent Events, the byte offset after each its id. */
const tail = (file: string, offset: number): Stream.Stream<string, never, FileSystem.FileSystem> =>
  Stream.unwrap(Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const decoder = new TextDecoder()
    const state = { offset, pending: new Uint8Array(0), start: offset, idle: 0 }
    const read = Effect.gen(function*() {
      const size = globalThis.Number((yield* fs.stat(file)).size)
      if (size < state.offset) Object.assign(state, { offset: 0, pending: new Uint8Array(0), start: 0 })
      if (size === state.offset) return []
      const chunks = yield* Stream.runCollect(
        fs.stream(file, { offset: state.offset, bytesToRead: size - state.offset })
      )
      state.offset = size
      return chunks
    })
    const look = Effect.map(Effect.orElseSucceed(read, () => []), (chunks): ReadonlyArray<string> => {
      const events = Array.flatMap(chunks, (chunk) => linesOf(state, chunk, decoder))
      state.idle = events.length === 0 ? state.idle + 1 : 0
      if (state.idle < IDLE) return events
      state.idle = 0
      return [": keep-alive\n\n"]
    })
    const retry = Sse.encoder.write(new Sse.Retry({ duration: Duration.seconds(1), lastEventId: undefined }))
    return Stream.concat(
      Stream.make(retry),
      Stream.flattenIterable(Stream.mapEffect(Stream.tick(POLL), () => look))
    )
  }))

const decodeLine = Schema.decodeUnknownOption(Observe.BundleLineJson)

/** The events of the whole lines a chunk ends, what is left kept for the next. */
const linesOf = (
  state: { pending: Uint8Array; start: number },
  chunk: Uint8Array,
  decoder: TextDecoder
): ReadonlyArray<string> => {
  const bytes = new Uint8Array(state.pending.length + chunk.length)
  bytes.set(state.pending)
  bytes.set(chunk, state.pending.length)
  const events: Array<string> = []
  let from = 0
  for (let at = bytes.indexOf(10); at >= 0; at = bytes.indexOf(10, from)) {
    const line = String.trim(decoder.decode(bytes.subarray(from, at)))
    from = at + 1
    if (line !== "") events.push(eventOf(line, state.start + from))
  }
  state.start += from
  state.pending = bytes.length - from > LINE ? new Uint8Array(0) : bytes.slice(from)
  if (bytes.length - from > LINE) state.start += bytes.length - from
  return events
}

/** A bundle's line as an event named for its case (`header`, `span`, `entry`, `footer`), the line its data. */
const eventOf = (line: string, end: number): string =>
  Sse.encoder.write({
    _tag: "Event",
    event: Option.match(decodeLine(line), { onNone: () => "invalid", onSome: (l) => String.toLowerCase(l._tag) }),
    id: `${end}`,
    data: line
  })

/** The route of `/api/live`: the bundle named, from its end (or `?at=start`, or the `Last-Event-ID` resumed). */
const live = (options: Options) =>
  Effect.gen(function*() {
    const params = yield* HttpServerRequest.ParsedSearchParams
    const request = yield* HttpServerRequest.HttpServerRequest
    const fs = yield* FileSystem.FileSystem
    const source = yield* Questions.sourceOf(single(params, "from") ?? options.from)
    if (!String.endsWith(".ndjson")(source)) {
      return problem(400, `${source} is not a bundle being written: live tails an NDJSON bundle (ED_BUNDLE)`)
    }
    const info = yield* Effect.mapError(
      fs.stat(source),
      () => new Questions.Unanswered({ message: `no bundle at ${source}`, reason: "source" })
    )
    const resumed = Option.flatMap(Headers.get(request.headers, "last-event-id"), Number.parse)
    const offset = Option.getOrElse(
      resumed,
      () => (single(params, "at") === "start" ? 0 : globalThis.Number(info.size))
    )
    return HttpServerResponse.stream(
      Stream.encodeText(Stream.provideService(tail(source, offset), FileSystem.FileSystem, fs)),
      { contentType: "text/event-stream", headers: { "cache-control": "no-cache", "x-accel-buffering": "no" } }
    )
  })

/** A run's report, and a second's beside it when asked. */
const reportOf = Effect.fn("effect-diagram/dev/workbench/reportOf")(function*(params: Params, options: Options) {
  const source = yield* Questions.sourceOf(single(params, "from") ?? options.from)
  const other = single(params, "against") ?? options.against
  const bundle = yield* Questions.load(source)
  const against = other === undefined ? undefined : { source: other, bundle: yield* Questions.load(other) }
  return Report.make(bundle, { source, against, served: true, live: String.endsWith(".ndjson")(source) })
})

/** The route of `/api/<question>`. */
const ask = (options: Options) =>
  Effect.gen(function*() {
    const name = (yield* HttpRouter.params)["name"] ?? ""
    const q = Questions.questionNamed(name)
    if (q === undefined) return problem(404, `no question ${name}: GET /api/questions lists them`)
    const params = yield* HttpServerRequest.ParsedSearchParams
    const answer = yield* q.answer(inputOf(q, params, options)).pipe(
      Effect.tapError((e) => counted(name, e.reason ?? "unanswered"))
    )
    yield* counted(name, "answered")
    return yield* etagged(yield* Effect.orDie(jsonText(answer.json)), "application/json")
  })

/** Every question as `/api/questions` lists it. */
const listing = Array.map(Questions.QUESTIONS, (q) => ({
  name: q.name,
  description: q.description,
  route: `/api/${q.name}`,
  tools: Questions.toolNames(q),
  parameters: q.parameters
}))

/** The workbench's routes, each given the services the router was made with and a reader that keeps a read a moment. */
const routes = (options: Options) =>
  HttpRouter.use(
    Effect.fn("effect-diagram/dev/workbench/routes")(function*(router) {
      const services = Context.pick(FileSystem.FileSystem, Path.Path, HttpClient.HttpClient, Digest.Digest)(
        yield* Effect.context<Services>()
      )
      const reads = yield* Cache.makeWith((source: string) => Questions.readSource(source), {
        capacity: 8,
        timeToLive: (exit) => (Exit.isSuccess(exit) ? KEPT : Duration.zero)
      })
      const read: Questions.Read = (source) => Cache.get(reads, source)
      const served = <R>(handler: Effect.Effect<HttpServerResponse.HttpServerResponse, Questions.Unanswered, R>) =>
        orProblem(handler).pipe(Effect.provideService(Questions.Reader, read), Effect.provideContext(services))
      yield* router.add(
        "GET",
        "/",
        served(Effect.gen(function*() {
          const report = yield* reportOf(yield* HttpServerRequest.ParsedSearchParams, options)
          return yield* etagged(yield* Page.render(report), "text/html; charset=utf-8")
        }))
      )
      yield* router.add(
        "GET",
        "/api/questions",
        served(Effect.flatMap(
          Effect.orDie(jsonText(listing)),
          (body) => etagged(body, "application/json")
        ))
      )
      yield* router.add(
        "GET",
        "/api/report",
        served(Effect.gen(function*() {
          const report = yield* reportOf(yield* HttpServerRequest.ParsedSearchParams, options)
          return yield* etagged(yield* Effect.orDie(reportText(report)), "application/json")
        }))
      )
      yield* router.add("GET", "/api/live", served(live(options)))
      yield* router.add("GET", "/api/:name", served(ask(options)))
      yield* router.add(
        "*",
        "*",
        (request) =>
          Effect.succeed(
            problem(404, `nothing at ${request.method} ${request.url}: GET / for the page, /api/questions`)
          )
      )
    })
  )

/**
 * The workbench as routes on a router: the page, the API, the live tail and `/metrics`, and the OTLP proxy when
 * asked. What it needs it takes when it is built.
 */
export const layer = (options: Options): Layer.Layer<never, never, HttpRouter.HttpRouter | Services> =>
  Layer.mergeAll(
    routes(options),
    PrometheusMetrics.layerHttp(),
    options.otlpProxy === undefined
      ? Layer.empty
      : OtlpProxy.layer({ baseUrl: options.otlpProxy, prefix: "/otlp" }).pipe(Layer.provide(FetchHttpClient.layer))
  )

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
  if (server.address._tag === "UnixPathAddress") return
  const mac = yield* onTheMac(server.address.port)
  if (Option.isSome(mac)) yield* Console.log(mac.value)
}))

/** The page of a run written to `file` as a standalone report: every slice it can hold inlined, no server needed. */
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
      fs.writeFileString(target, html),
      (e) => new Questions.Unanswered({ message: `could not write ${target}: ${e.message}`, reason: "output" })
    )
    yield* Console.log(`wrote ${target}`)
  }
)

const said = (e: Questions.Unanswered): CliError.UserError =>
  new CliError.UserError({ cause: e, userMessage: e.message })

const optionalText = (name: string, description: string) =>
  Flag.optional(Flag.withDescription(Flag.String(name), description))

/** `dev viz`: the workbench served until interrupted, or its page written as a report. */
export const command = Command.make("viz", {
  from: optionalText("from", "The run: a bundle, a span log or a folder of them (the latest unless given)."),
  against: optionalText("against", "A second run, for the A/B view: its distributions, flamegraph and report diff."),
  port: Flag.withDefault(Flag.withDescription(Flag.Int("port"), "The port to serve on (0: any free one)."), 0),
  html: optionalText("html", "Write the page to this file as a standalone report, and serve nothing."),
  otlpProxy: optionalText("otlp-proxy", "A collector to proxy OTLP to under /otlp/v1/<signal>, for a browser.")
}, (given): Effect.Effect<void, CliError.UserError, Questions.Services> => {
  const options: Options = {
    from: Option.getOrUndefined(given.from),
    against: Option.getOrUndefined(given.against),
    otlpProxy: Option.getOrUndefined(given.otlpProxy)
  }
  if (Option.isSome(given.html)) {
    return writeReport(given.html.value, options).pipe(Effect.mapError(said))
  }
  return Layer.launch(
    announce.pipe(
      Layer.provideMerge(HttpRouter.serve(layer(options), { disableLogger: true, disableListenLog: true })),
      Layer.provide([BunHttpServer.layer({ hostname: "localhost", port: given.port }), Digest.layerWebCrypto])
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
      "and a live tail of a bundle being written; its API answers every question as JSON. `--html` writes the page " +
      "as one standalone file instead."
  )
)
