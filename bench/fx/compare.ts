/**
 * Every gradient, pattern, effect, clip and blend `Svg.write` draws (plan phase 4c), drawn by headless Chrome from
 * `Svg.write` and by resvg through `Png.write`, light and dark, and the live view (`DiagramView`) in Chrome: how far
 * resvg and the view are from Chrome's `Svg.write` per case, as the mean difference of a colour channel (0 to 255)
 * and the share of pixels apart by more than 24 in some channel. Each case's pictures go to the out folder with an
 * index.html showing them side by side, and the numbers to fx.json.
 *
 * And what a video draws (plan phase 4e): the case as `Frames` draws it (literal colours, grain repeated from a tile,
 * a layer pasted from its sprite), apart from Chrome and from `Png.write`; and Chrome's `Svg.write` with literal
 * colours, apart from its own with custom properties.
 *
 *   bun --conditions=@effect-diagram/source bench/fx/compare.ts [--out <dir>] [--chrome <path>] [--max <mean>]
 *
 * With --max, it exits 1 when a case's mean is over it; without, it only reports.
 *
 * The cases are in cases.ts, the pictures drawn without a browser in pictures.ts.
 */
// First: it stops the script, before any module of the library runs, without the source condition.
import "../lib/source.ts"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as FileSystem from "effect/FileSystem"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"
import type { Page } from "puppeteer-core"
import type * as Scene from "../../packages/effect-diagram/src/Scene.ts"
import * as Svg from "../../packages/effect-diagram/src/Svg.ts"
import { flag, home, localConfig } from "../lib/cli.ts"
import * as Host from "../lib/host.ts"
import * as Json from "../lib/json.ts"
import { ROOT } from "../lib/workspace.ts"
import { type Case, cases, H, sceneOf, W } from "./cases.ts"
import * as Pictures from "./pictures.ts"

const SCHEMES = ["light", "dark"] as const

/** Chrome failed: to load, to launch, or on a page. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off
class ChromeFailed extends Schema.TaggedError<ChromeFailed>()("ChromeFailed", { error: Schema.String }) {
  override get message(): string {
    return this.error
  }
}

/** A call into puppeteer, its rejection as `ChromeFailed` with what it said. */
const chrome = <A>(call: () => Promise<A>) =>
  Effect.tryPromise({ try: call, catch: (error) => new ChromeFailed({ error: globalThis.String(error) }) })

/** One case in one scheme: how far each picture is from Chrome's `Svg.write`, and Frames from resvg. */
interface Row {
  readonly name: string
  readonly scheme: string
  readonly resvg: Pictures.Apart
  readonly view: Pictures.Apart
  readonly frames: Pictures.Apart
  readonly same: Pictures.Apart
  readonly literal: Pictures.Apart
}

/** Every case in both schemes drawn by Chrome, resvg, the view and Frames; the pictures written to `out`. */
const drawAll = Effect.fn("bench/fx/drawAll")(function*(out: string, executablePath: string) {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const rgba = yield* Pictures.pixels()
  const puppeteer = (yield* chrome(() => import("puppeteer-core"))).default
  const profile = yield* fs.makeTempDirectoryScoped({ prefix: "ed-fx-chrome-" })
  const browser = yield* Effect.acquireRelease(
    chrome(() =>
      puppeteer.launch({
        executablePath,
        headless: true,
        args: ["--hide-scrollbars", "--no-first-run", "--force-color-profile=srgb", `--user-data-dir=${profile}`],
        defaultViewport: { width: W, height: H, deviceScaleFactor: 1 }
      })
    ),
    (browser) => Effect.promise(() => browser.close())
  )
  yield* fs.makeDirectory(out, { recursive: true })
  // The view is HTML, written into a page of its own: an SVG document takes no HTML.
  const [page, viewPage, literalPage] = [
    yield* chrome(() => browser.newPage()),
    yield* chrome(() => browser.newPage()),
    yield* chrome(() => browser.newPage())
  ]
  const shoot = (p: Page) => chrome(() => p.screenshot({ type: "png", clip: { x: 0, y: 0, width: W, height: H } }))
  const open = (p: Page, svg: string) =>
    chrome(() => p.goto(`data:image/svg+xml;base64,${Base64.encode(svg)}`, { waitUntil: "load" }))
  const one = Effect.fnUntraced(function*(c: Case, scene: Scene.Scene, scheme: "light" | "dark") {
    const svg = Svg.write(scene, { scheme })
    yield* open(page, svg)
    const shot = yield* shoot(page)
    const html = yield* Pictures.view(scene, scheme)
    yield* chrome(() => viewPage.setContent(`<!doctype html><body style="margin:0">${html}</body>`))
    const viewed = yield* shoot(viewPage)
    const theirs = yield* Pictures.png(scene, scheme)
    const framed = yield* Pictures.frame(scene, scheme)
    yield* open(literalPage, Svg.write(scene, { scheme, colorMode: "literal" }))
    const literalShot = yield* shoot(literalPage)
    const stem = path.join(out, `${c.name}.${scheme}`)
    yield* fs.writeFileString(`${stem}.svg`, svg)
    yield* fs.writeFile(`${stem}.chrome.png`, shot)
    yield* fs.writeFile(`${stem}.view.png`, viewed)
    yield* fs.writeFile(`${stem}.resvg.png`, theirs)
    yield* fs.writeFile(`${stem}.frames.png`, framed)
    const ours = rgba(shot)
    const row: Row = {
      name: c.name,
      scheme,
      resvg: Pictures.apart(ours, rgba(theirs)),
      view: Pictures.apart(ours, rgba(viewed)),
      frames: Pictures.apart(ours, rgba(framed)),
      same: Pictures.apart(rgba(theirs), rgba(framed)),
      literal: Pictures.apart(ours, rgba(literalShot))
    }
    return row
  })
  const rows = yield* Effect.forEach(cases, (c) => {
    const scene = sceneOf(c)
    return Effect.forEach(SCHEMES, (scheme) => one(c, scene, scheme), { concurrency: 1 })
  }, { concurrency: 1 })
  return Array.flatten(rows)
})

const pct = (v: number) => `${(v * 100).toFixed(1)}%`
const worst = (r: Row) => Math.max(r.resvg.mean, r.view.mean)
const both = (a: Pictures.Apart) => `${Str.padStart(a.mean.toFixed(2), 6)} ${Str.padStart(pct(a.far), 7)}`
const head = (k: string) => Str.padEnd(k, 14)

/** The table on stdout, the most apart first; then each measure's mean over every row, summed in drawing order. */
const table = (rows: ReadonlyArray<Row>, sorted: ReadonlyArray<Row>, out: string): ReadonlyArray<string> => {
  const cols = `${Str.padStart("mean", 6)} ${Str.padStart("> 24", 7)}`
  const mean = (k: "resvg" | "view" | "frames" | "same" | "literal") =>
    (Array.reduce(rows, 0, (s, r) => s + r[k].mean) / rows.length).toFixed(2)
  return [
    `${Str.padEnd("", 29)} ${head("resvg")} ${head("view")} ${head("frames")} ${head("frames/resvg")} literal (Chrome)`,
    `${Str.padEnd("case", 22)} ${Str.padEnd("scheme", 6)} ${cols} ${cols} ${cols} ${cols} ${cols}`,
    ...Array.map(
      sorted,
      (r) =>
        `${Str.padEnd(r.name, 22)} ${Str.padEnd(r.scheme, 6)} ${both(r.resvg)} ${both(r.view)} ${both(r.frames)} ${
          both(r.same)
        } ${both(r.literal)}`
    ),
    `\n${rows.length} drawings, mean ${mean("resvg")} to resvg, ${mean("view")} to the view, ${
      mean("frames")
    } to Frames (${mean("same")} from resvg), ${mean("literal")} to literal colours; written to ${out}`
  ]
}

/** One case's figure on index.html: its four pictures side by side. */
const cell = (r: Row) => {
  const stem = `${r.name}.${r.scheme}`
  return `<figure><figcaption>${stem}: ${r.resvg.mean.toFixed(2)} resvg, ${r.view.mean.toFixed(2)} view</figcaption>`
    + `<img src="${stem}.chrome.png" title="Chrome"><img src="${stem}.resvg.png" title="resvg">`
    + `<img src="${stem}.view.png" title="DiagramView in Chrome"><img src="${stem}.frames.png" title="Frames"></figure>`
}

Host.main(
  Effect.gen(function*() {
    const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
    const local = yield* localConfig()
    const out = yield* home(flag("--out") ?? path.join(ROOT, "bench/runs/fx"))
    const executablePath = flag("--chrome") || local.chrome
      || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    const max = flag("--max") === undefined ? undefined : Number(flag("--max"))
    const rows = yield* Effect.scoped(drawAll(out, executablePath))
    const sorted = Array.sort(rows, Order.flip(Order.mapInput(Order.Number, worst)))
    yield* Effect.forEach(table(rows, sorted, out), (line) => Console.log(line), { concurrency: 1, discard: true })
    yield* fs.writeFileString(path.join(out, "fx.json"), yield* Json.pretty({ chrome: executablePath, rows: sorted }))
    yield* fs.writeFileString(
      path.join(out, "index.html"),
      `<!doctype html><meta charset="utf-8"><title>Chrome | resvg</title><style>body{font:12px system-ui;margin:16px}`
        + `figure{display:inline-block;margin:0 16px 16px 0}figcaption{margin-bottom:4px}img{margin-right:4px}</style>`
        + `<p>Each case in Chrome (left) and resvg (right), the most apart first.</p>${
          Array.join(Array.map(sorted, cell), "")
        }`
    )
    if (max !== undefined && Array.some(sorted, (r) => worst(r) > max)) return yield* new Host.Stop({ code: 1 })
  }).pipe(Effect.provide(Pictures.layer))
)
