/**
 * What the workbench (`../workbench.ts`) lets in, and what it lets a request read. Its server binds 127.0.0.1, and
 * every request passes `layerGuard` first:
 *
 * - its `Host` must name this machine (`localhost`, `127.0.0.1`, `[::1]`), the Mac's mirror of its ports
 *   (`dev-https.test`, as `dev-url` gives it) or a name given with `--allow-host`, on any port (the mirror serves local
 *   3773 as 13773), so a page whose own name was pointed here (DNS rebinding) is refused: 403. A request with no `Host`
 *   is let in: every browser sends one, and only a browser can be made to ask for another site;
 * - a browser's request made from another site is refused (403): an `Origin` whose host is none of those names, or
 *   `Sec-Fetch-Site: cross-site` unless it is a top-level navigation (a link followed, which shows the answer to its own
 *   reader alone) or the OTLP proxy's CORS (`/otlp/*`, from an origin of those names);
 * - every response says that no frame may hold it, no type be sniffed and no referrer be sent, and carries the page's
 *   Content-Security-Policy (`Page.policy`).
 *
 * A path a request names (`from`, `against`, `folder`...) is read only inside the folders the workbench may read
 * (`rootsOf`): the span logs' folder, the folders of the runs it was started on, and those given with `--allow-dir`. The
 * path is resolved through every link first (`canonical`), what is checked is what is read, so no link leads out: 403.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Headers from "effect/http/Headers"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as ProblemDetails from "effect/http/ProblemDetails"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import type * as Types from "effect/Types"
import { SPAN_LOGS } from "../telemetry.ts"
import * as Page from "./page.ts"
import { isRemote } from "./source.ts"

/** A request the workbench will not answer: 400 for what does not read, 403 for what it may not have. */
export class Refused extends Schema.TaggedError<Refused, { readonly "~effect-diagram/dev/Refused": unique symbol }>()(
  "Refused",
  { status: Schema.Literals([400, 403]), message: Schema.String }
) {}

const TITLES: Readonly<Record<number, string>> = {
  400: "Bad Request",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  422: "Unprocessable Content",
  500: "Internal Server Error"
}

/** An RFC 9457 problem: its status, its title, and what went wrong. */
export const problem = (status: number, detail: string): HttpServerResponse.HttpServerResponse =>
  ProblemDetails.toResponse({ type: ProblemDetails.blankType, status, title: TITLES[status] ?? "", detail })

// ── What a request names ─────────────────────────────────────────────────────────────────────────────────────────────

/** A request's query, each parameter given once or many times. */
export type Params = Readonly<Record<string, string | ReadonlyArray<string>>>

/** A query parameter's values, given once or many times, by its name or its kebab-case one (`minMs`, `min-ms`). */
export const valuesOf = (params: Params, key: string): ReadonlyArray<string> => {
  const given = params[key] ?? params[String.kebabCase(key)]
  return given === undefined ? [] : typeof given === "string" ? [given] : given
}

/** A query parameter's last value; none when it is not given, or given empty (`?from=` is no source). */
export const single = (params: Params, key: string): string | undefined =>
  Option.getOrUndefined(Option.filter(Array.last(valuesOf(params, key)), String.isNonEmpty))

/** A request URL's path, its query and fragment left off. */
export const pathOf = (url: string): string => String.replace(url, /[?#][\s\S]*$/, "")

// ── Who may ask ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** The host names a request may be addressed to, on any port: this machine's, and the Mac's mirror's (`dev-url`). */
export const HOSTS: ReadonlyArray<string> = ["localhost", "127.0.0.1", "[::1]", "dev-https.test"]

/** The host names a request may be addressed to: `HOSTS` and those given (`--allow-host`), in lower case. */
export const hostsOf = (given: ReadonlyArray<string> | undefined): ReadonlyArray<string> =>
  Array.dedupe([...HOSTS, ...Array.map(given ?? [], (name) => String.toLowerCase(String.trim(name)))])

/** A `Host` header's name (`name[:port]`, `[v6][:port]`), in lower case and without its port; none when it is no name. */
export const hostnameOf = (host: string): string | undefined => {
  const name = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::\d{1,5})?$/i.exec(String.trim(host))?.[1]
  return name === undefined ? undefined : String.toLowerCase(name)
}

/** Whether an `Origin` is an http(s) one whose host is one of `hosts`, on any port (`null` and other schemes are not). */
export const isAllowedOrigin = (hosts: ReadonlyArray<string>) => (origin: string): boolean =>
  Result.match(Url.fromString(origin), {
    onFailure: () => false,
    onSuccess: (url) =>
      (url.protocol === "http:" || url.protocol === "https:") &&
      Array.contains(hosts, String.toLowerCase(url.hostname))
  })

/** What `refusalOf` reads of a request. */
export interface Asked {
  readonly method: string
  readonly path: string
  readonly headers: Headers.Headers
}

const header = (asked: Asked, name: string): string | undefined =>
  Option.getOrUndefined(Headers.get(asked.headers, name))

/** Whether a request is a browser's top-level navigation: a link followed, a URL typed, whose answer only it shows. */
const isNavigation = (asked: Asked): boolean =>
  (asked.method === "GET" || asked.method === "HEAD") && header(asked, "sec-fetch-mode") === "navigate" &&
  header(asked, "sec-fetch-dest") === "document"

/**
 * Why a request is refused, or nothing when it is let in: a `Host` that is no name (400) or none of `hosts` (403), an
 * `Origin` of none of them (403), or a request from another site (`Sec-Fetch-Site: cross-site`) that is neither a
 * navigation nor, on a path `cors` takes, from an allowed origin (403).
 */
export const refusalOf = (
  asked: Asked,
  hosts: ReadonlyArray<string>,
  cors: (path: string) => boolean
): Refused | undefined => {
  const host = header(asked, "host")
  const name = host === undefined ? undefined : hostnameOf(host)
  if (host !== undefined && name === undefined) {
    return new Refused({ status: 400, message: `the Host header ${host} names no host` })
  }
  if (name !== undefined && !Array.contains(hosts, name)) {
    return new Refused({
      status: 403,
      message: `the workbench answers to ${Array.join(hosts, ", ")}, not ${name}: --allow-host ${name} adds it`
    })
  }
  const origin = header(asked, "origin")
  const allowed = origin !== undefined && isAllowedOrigin(hosts)(origin)
  if (origin !== undefined && !allowed) {
    return new Refused({ status: 403, message: `a request from ${origin} is refused: it is not this machine's` })
  }
  if (header(asked, "sec-fetch-site") === "cross-site" && !isNavigation(asked) && !(allowed && cors(asked.path))) {
    return new Refused({ status: 403, message: "a request another site made is refused" })
  }
  return undefined
}

/** The headers every response carries: the page's policy (no frame may hold it), no sniffing, no referrer. */
const securedBy = (policy: string) =>
  HttpServerResponse.setHeaders({
    "content-security-policy": `${policy}; frame-ancestors 'none'`,
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer"
  })

/**
 * The guard as the router's global middleware: a request `refusalOf` refuses is answered with its problem, and every
 * answer is secured (`securedBy`). `cors` says which paths the OTLP proxy answers CORS on.
 */
export const layerGuard = (hosts: ReadonlyArray<string>, cors: (path: string) => boolean) =>
  HttpRouter.middleware(
    Effect.map(Page.scriptSource, (script) => {
      const secured = securedBy(Page.policy(true, script))
      return (app: Effect.Effect<HttpServerResponse.HttpServerResponse, Types.unhandled>) =>
        Effect.gen(function*() {
          const request = yield* HttpServerRequest.HttpServerRequest
          const asked = { method: request.method, path: pathOf(request.url), headers: request.headers }
          const refused = refusalOf(asked, hosts, cors)
          return secured(refused === undefined ? yield* app : problem(refused.status, refused.message))
        })
    }),
    { global: true }
  )

// ── What may be read ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The most links followed to resolve one path, as an OS stops at (`ELOOP`). */
const HOPS = 40

/**
 * A path as it is on disk: absolute, every link in it resolved (`realPath`). Of a path that is not there, its nearest
 * folder that is resolved and the rest added; of a link to nothing, where it points, resolved the same way.
 */
export const canonical = (file: string): Effect.Effect<string, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const resolve = (at: string, hops: number): Effect.Effect<string> =>
      Effect.catch(fs.realPath(at), () =>
        Effect.matchEffect(fs.readLink(at), {
          onSuccess: (target) =>
            hops >= HOPS ? Effect.succeed(at) : resolve(path.resolve(path.dirname(at), target), hops + 1),
          onFailure: () => {
            const parent = path.dirname(at)
            return parent === at
              ? Effect.succeed(at)
              : Effect.map(resolve(parent, hops), (folder) => path.join(folder, path.basename(at)))
          }
        }))
    return yield* resolve(path.resolve(file), 0)
  })

/** What the folders a request may read in are made of: the runs the workbench was started on, and those given. */
export interface Rooted {
  readonly from?: string | undefined
  readonly against?: string | undefined
  readonly allowDirs?: ReadonlyArray<string> | undefined
}

/**
 * The folders a request may name paths in, each `canonical`: the span logs' (`SPAN_LOGS`), the folder of each run the
 * workbench was started on (`--from`, `--against`), and each given (`--allow-dir`).
 */
export const rootsOf = (
  rooted: Rooted
): Effect.Effect<ReadonlyArray<string>, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const path = yield* Path.Path
    const runs = Array.filter(
      [rooted.from ?? "", rooted.against ?? ""],
      (source) => String.isNonEmpty(source) && !isRemote(source)
    )
    const folders = [
      SPAN_LOGS,
      ...Array.map(runs, (run) => path.dirname(path.resolve(run))),
      ...(rooted.allowDirs ?? [])
    ]
    return Array.dedupe(yield* Effect.forEach(folders, canonical, { concurrency: 1 }))
  })

/** Whether `file` is `root` or under it. */
const isUnder = (path: Path.Path, root: string, file: string): boolean =>
  file === root || String.startsWith(String.endsWith(path.sep)(root) ? root : `${root}${path.sep}`)(file)

/**
 * The path a request names under `key`, `canonical` and inside `roots`, or refused: 400 when it is no path, 403 when
 * it is outside them (or leads outside through a link). What is read is the path this gives. A `source` may name a run
 * in Jaeger instead (`jaeger:<service>`, `trace:<id>`), which is no file.
 */
export const confine = (roots: ReadonlyArray<string>, key: string, given: string, source: boolean) =>
  Effect.gen(function*() {
    if (source && isRemote(given)) return given
    if (String.includes("\u0000")(given)) {
      return yield* new Refused({ status: 400, message: `${key}: no path holds NUL` })
    }
    const path = yield* Path.Path
    const file = yield* canonical(given)
    if (Array.some(roots, (root) => isUnder(path, root, file))) return file
    return yield* new Refused({
      status: 403,
      message: `${key}: ${given} is outside the folders the workbench may read (${Array.join(roots, ", ")}): ` +
        "start it with --allow-dir <folder> to read there"
    })
  })

/** The path a query names under `key` (its last value; none when not given or empty), confined (`confine`). */
export const pathParam = (params: Params, key: string, roots: ReadonlyArray<string>, source: boolean) => {
  const given = single(params, key)
  return given === undefined ? Effect.undefined : confine(roots, key, given, source)
}
