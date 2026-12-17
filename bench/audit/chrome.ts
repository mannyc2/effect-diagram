/**
 * The audit's measuring in Chrome (s4's measure.ts): every drawing opened in headless Chrome through harness.js once
 * per run (a font and a page scheme, the OS scheme emulated), four pages at a time, served from the out folder; what
 * each page measured, by drawing and run, written to metrics-raw.json.
 */
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Console from "effect/Console"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"
import * as os from "node:os"
import type { Browser } from "puppeteer-core"
import { oneSpace } from "./json.ts"

/** Chrome failed: to load, to launch, or on a page. */
export class ChromeFailed
  extends Schema.TaggedError<ChromeFailed, { readonly "~effect-diagram/bench/ChromeFailed": unique symbol }>()(
    "ChromeFailed",
    { error: Schema.String }
  )
{
  override get message(): string {
    return this.error
  }
}

/** Where Chrome usually is on this platform, in the order they are tried: macOS's app, else Linux's binaries. */
const CHROMES: ReadonlyArray<string> = os.platform() === "darwin"
  ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
  : ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"]

/** Chrome when neither --chrome nor bench/local.json says: the first of this platform's usual places that exists. */
export const defaultChrome = Effect.fn("bench/audit/defaultChrome")(function*() {
  const fs = yield* FileSystem.FileSystem
  const found = yield* Effect.findFirst(CHROMES, (p) => Effect.orElseSucceed(fs.exists(p), () => false))
  return Option.getOrElse(found, () => CHROMES[0]!)
})

/** A call into puppeteer, its rejection as `ChromeFailed` with what it said. */
const chrome = <A>(call: () => Promise<A>) =>
  Effect.tryPromise({ try: call, catch: (error) => new ChromeFailed({ error: globalThis.String(error) }) })

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;padding:0} .c{margin:0 0 48px 0} .fit svg{width:100%;height:auto;display:block} .nat{overflow-x:auto} .nat svg{display:block}
</style></head><body><div id="root"></div><script src="/harness.js"></script></body></html>`

/** One drawing's box on the page: the variant drawn, the page width, and whether it fits the width or keeps its own. */
interface Container {
  readonly key: string
  readonly variant: string
  readonly width: number
  readonly mode: "fit" | "nat"
}

/** One run over every drawing: a font, a page and OS scheme, the boxes it opens and those it looks into deeply. */
interface Run {
  readonly run: string
  readonly font: string
  readonly edFont?: string
  readonly forceFont?: boolean
  readonly scheme: string
  readonly pageBg: string
  readonly pageBgRgb: string
  readonly containers: ReadonlyArray<Container>
  readonly deep: ReadonlyArray<string>
  readonly shots: ReadonlyArray<string>
  readonly empty: ReadonlyArray<string>
}

const C = (key: string, variant: string, width: number, mode: "fit" | "nat"): Container => ({
  key,
  variant,
  width,
  mode
})
const ALL = Array.flatMap([390, 768, 1440], (w) => [
  C(`d${w}f`, "default", w, "fit"),
  C(`d${w}n`, "default", w, "nat"),
  C(`r${w}f`, `room${w}`, w, "fit"),
  C(`r${w}n`, `room${w}`, w, "nat")
])
const ONE = [C("d1440n", "default", 1440, "nat")]
const light = { scheme: "light", pageBg: "#ffffff", pageBgRgb: "rgb(255, 255, 255)" }
const dark = { scheme: "dark", pageBg: "#18181b", pageBgRgb: "rgb(24, 24, 27)" }
const onLight = { pageBg: "#ffffff", pageBgRgb: "rgb(255, 255, 255)" }
const none = { shots: [], empty: [] }

/** A forced face's run name: light_systemui, light_arial, light_verdana, light_times. */
const faceRun = (edFont: string): string =>
  `light_${edFont === "system-ui" ? "systemui" : Str.toLowerCase(Array.headNonEmpty(Str.split(edFont, " ")))}`

/** r11's runs; with the dark and auto drawings, the explicit dark scheme and the auto one on both pages too. */
const runsOf = (schemes: boolean): ReadonlyArray<Run> => [
  { run: "light_geist", font: "geist", ...light, containers: ALL, deep: ["d1440n", "r390n", "r768n"], ...none },
  { run: "light_system", font: "system", ...light, containers: ALL, deep: ["d1440n", "r390n"], ...none },
  ...Array.map(["system-ui", "Arial", "Verdana", "Times New Roman"], (edFont): Run => ({
    run: faceRun(edFont),
    font: "geist",
    edFont,
    forceFont: true,
    ...light,
    containers: ONE,
    deep: ["d1440n"],
    ...none
  })),
  { run: "dark_geist", font: "geist", ...dark, containers: ONE, deep: ["d1440n"], ...none },
  { run: "mismatch_geist", font: "geist", ...dark, ...onLight, containers: ONE, deep: ["d1440n"], ...none },
  ...(schemes
    ? [
      {
        run: "dark_explicit",
        font: "geist",
        ...dark,
        containers: [C("d1440n", "dark", 1440, "nat")],
        deep: ["d1440n"],
        ...none
      },
      {
        run: "dark_auto",
        font: "geist",
        ...dark,
        containers: [C("d1440n", "auto", 1440, "nat")],
        deep: ["d1440n"],
        ...none
      },
      {
        run: "mismatch_auto",
        font: "geist",
        ...dark,
        ...onLight,
        containers: [C("d1440n", "auto", 1440, "nat")],
        deep: ["d1440n"],
        ...none
      }
    ]
    : [])
]

/** A requested path with its escapes decoded; none if they are malformed. */
const decodePath = Schema.decodeOption(Schema.StringFromUriComponent)

/** The page, harness.js, the drawings in the out folder and the library's fonts, served on a free port. */
const serve = Effect.fn("bench/audit/serve")(function*(out: string, fonts: string) {
  const path = yield* Path.Path
  const bad = () => new Response("bad request", { status: 400 })
  const at = (p: string): Response => {
    if (p === "/h") return new Response(PAGE, { headers: { "content-type": "text/html" } })
    if (p === "/harness.js") {
      return new Response(Bun.file(path.join(import.meta.dirname, "harness.js")), {
        headers: { "content-type": "text/javascript" }
      })
    }
    if (Str.startsWith(p, "/draw/")) {
      return Option.match(decodePath(p), {
        onNone: bad,
        onSome: (file) => new Response(Bun.file(path.join(out, file)), { headers: { "content-type": "image/svg+xml" } })
      })
    }
    if (Str.startsWith(p, "/fonts/")) {
      return new Response(Bun.file(path.join(fonts, Str.slice(p, 7))), { headers: { "content-type": "font/woff2" } })
    }
    return new Response("no", { status: 404 })
  }
  const respond = (req: Request): Response =>
    Result.match(Url.fromString(req.url), { onFailure: bad, onSuccess: (url) => at(url.pathname) })
  return yield* Effect.acquireRelease(
    Effect.sync(() => Bun.serve({ port: 0, fetch: respond })),
    (server) => Effect.promise(() => server.stop())
  )
})

/** One drawing in one run: harness.js set up on a fresh page, then everything it measures. */
const one = Effect.fn("bench/audit/one")(function*(browser: Browser, url: string, name: string, spec: Run) {
  const page = yield* chrome(() => browser.newPage())
  yield* chrome(() => page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: spec.scheme }]))
  yield* chrome(() => page.goto(url, { waitUntil: "load" }))
  const status: unknown = yield* chrome(() => page.evaluate((s: any) => (window as any).setup(s), { ...spec, name }))
  const measures: unknown = yield* chrome(() => page.evaluate(() => (window as any).measureAll()))
  yield* chrome(() => page.close())
  return { status, measures }
})

/** Every drawing named measured in every run by the Chrome at `executablePath`, into metrics-raw.json. */
export const measure = Effect.fn("bench/audit/measure")(
  function*(out: string, executablePath: string, fonts: string, names: ReadonlyArray<string>) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const puppeteer = (yield* chrome(() => import("puppeteer-core"))).default
    const runs = runsOf(yield* fs.exists(path.join(out, "draw/dark")))
    const queue = Array.flatMap(names, (name) => Array.map(runs, (spec) => [name, spec] as const))
    const load0 = os.loadavg()
    const [done, t0] = yield* Effect.scoped(Effect.gen(function*() {
      const profile = yield* fs.makeTempDirectoryScoped({ prefix: "ed-audit-chrome-" })
      const server = yield* serve(out, fonts)
      const browser = yield* Effect.acquireRelease(
        chrome(() =>
          puppeteer.launch({
            executablePath,
            headless: true,
            args: ["--hide-scrollbars", "--no-first-run", `--user-data-dir=${profile}`],
            defaultViewport: { width: 1500, height: 1000, deviceScaleFactor: 1 }
          })
        ),
        (browser) => Effect.promise(() => browser.close())
      )
      const url = `http://localhost:${server.port}/h`
      const start = yield* Clock.currentTimeMillis
      const measured = yield* Effect.forEach(queue, ([name, spec]) =>
        Effect.map(
          Effect.catchTag(one(browser, url, name, spec), "ChromeFailed", (e) => Effect.succeed({ error: e.error })),
          (result) => [name, spec.run, result] as const
        ), { concurrency: 4 })
      return [measured, start] as const
    }))
    const ms = Math.round((yield* Clock.currentTimeMillis) - t0)
    const diagrams = Record.map(
      Array.groupBy(done, ([name]) => name),
      (rows) => Record.fromEntries(Array.map(rows, ([, run, result]) => [run, result] as const))
    )
    const measuredAt = DateTime.formatIso(yield* DateTime.now)
    yield* fs.writeFileString(
      path.join(out, "metrics-raw.json"),
      yield* oneSpace({ measuredAt, chrome: executablePath, load: { start: load0, end: os.loadavg() }, ms, diagrams })
    )
    yield* Console.log(`audit: ${names.length} drawings, ${queue.length} page runs in Chrome, ${ms} ms`)
  }
)
