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
 *   bun bench/fx/compare.ts [--out <dir>] [--chrome <path>] [--max <mean>]
 *
 * With --max, it exits 1 when a case's mean is over it; without, it only reports.
 */
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as EffectPath from "effect/Path"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { Html, HtmlServer } from "effect/ui/html"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import * as Frames from "../../packages/effect-diagram/src/Frames.ts"
import * as Look from "../../packages/effect-diagram/src/Look.ts"
import * as Png from "../../packages/effect-diagram/src/Png.ts"
import * as Scene from "../../packages/effect-diagram/src/Scene.ts"
import * as Svg from "../../packages/effect-diagram/src/Svg.ts"
import * as Text from "../../packages/effect-diagram/src/Text.ts"
import { DiagramView } from "../../packages/effect-diagram/src/ui/BoardView.ts"
import { flag, home, localConfig } from "../lib/cli.ts"
import { ROOT } from "../lib/workspace.ts"

const local = localConfig()
const OUT = home(flag("--out") ?? path.join(ROOT, "bench/runs/fx"))
const CHROME = flag("--chrome") || local.chrome || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const MAX = flag("--max") === undefined ? undefined : Number(flag("--max"))
const [W, H] = [160, 100]
const SCHEMES = ["light", "dark"] as const

// --- The cases ----------------------------------------------------------------------------------------------------
const box = (id: string, paint: Scene.Paint, over: Partial<Omit<Scene.Rect, "_tag">> = {}): Scene.Rect => ({
  _tag: "Rect",
  id,
  role: "node",
  x: 40,
  y: 25,
  width: 80,
  height: 50,
  radius: 8,
  paint: { fill: "surface", stroke: "edge", strokeWidth: 1.5, ...paint },
  ...over
})
const line = (id: string, points: ReadonlyArray<Scene.Point>, paint: Scene.Paint): Scene.Path => ({
  _tag: "Path",
  id,
  role: "edge",
  outline: Scene.polyline(points),
  paint: { fill: "none", stroke: "accent", strokeWidth: 3, ...paint }
})
const fills: Record<string, Scene.FillDef> = {
  linear: {
    _tag: "LinearGradient",
    angle: 30,
    stops: [
      { offset: 0, color: "accent" },
      { offset: 0.6, color: "accentTint", opacity: 0.8 },
      { offset: 1, color: "danger" }
    ]
  },
  radial: {
    _tag: "RadialGradient",
    cx: 0.35,
    cy: 0.4,
    r: 0.7,
    stops: [{ offset: 0, color: "#ffffff" }, { offset: 1, color: "accent" }]
  },
  dots: { _tag: "Pattern", kind: "dots", size: 8, color: "accent", background: "accentTint" },
  grid: { _tag: "Pattern", kind: "grid", size: 10, color: "edge" },
  hatch: { _tag: "Pattern", kind: "hatch", size: 6, color: "text", strokeWidth: 1.5 },
  cross: { _tag: "Pattern", kind: "cross", size: 8, color: "danger", opacity: 0.6 },
  stripes: { _tag: "Pattern", kind: "stripes", size: 12, color: "accent", background: "surface" },
  custom: { _tag: "Pattern", kind: "custom", size: 12, color: "accent", path: "M6 1L11 11H1Z" }
}
const effects: Record<string, Scene.EffectDef> = {
  "inner-glow": { _tag: "Glow", blur: 3, color: "accent", inner: true },
  blur: { _tag: "Blur", radius: 2 },
  "film-grain": { _tag: "Grain", amount: 0.3, seed: 2 },
  "mono-grain": { _tag: "Grain", amount: 0.3, seed: 2, monochrome: true },
  spread: { _tag: "Shadow", dx: 3, dy: 5, blur: 4, spread: 3, color: "accent", opacity: 0.5 }
}
const builtIn = ["shadow-sm", "shadow-md", "shadow-hard", "sticker", "glow-accent", "grain-paper"]
const backdrop = box("ground", { fill: "linear", stroke: "none" }, { x: 0, y: 0, width: W, height: H, radius: 0 })
const ellipse: Scene.ClipShape = { _tag: "Ellipse", cx: 80, cy: 50, rx: 36, ry: 22 }
const star: Scene.ClipShape = {
  _tag: "Outline",
  outline: {
    ...Scene.polyline(
      [80, 18, 92, 42, 118, 46, 98, 62, 104, 86, 80, 74, 56, 86, 62, 62, 42, 46, 68, 42, 80, 18].flatMap((v, i, all) =>
        i % 2 === 0 ? [{ x: v, y: all[i + 1]! }] : []
      )
    ),
    closed: true
  }
}
const turned: Scene.Matrix = [0.94, 0.34, -0.34, 0.94, 22, -24]

interface Case {
  readonly name: string
  readonly marks: ReadonlyArray<Scene.Mark>
  readonly groups?: ReadonlyArray<Scene.Group>
}
const cases: ReadonlyArray<Case> = [
  ...Object.keys(fills).map((name) => ({ name: `fill-${name}`, marks: [box("a", { fill: name })] })),
  ...[...builtIn, ...Object.keys(effects)].map((name) => ({
    name: `effect-${name}`,
    marks: [box("a", { effect: name })]
  })),
  { name: "effect-stack", marks: [box("a", { fill: "dots", effect: ["sticker", "grain-paper"] })] },
  { name: "effect-posed", marks: [box("a", { effect: "shadow-hard" }, { transform: turned })] },
  { name: "line-shadow", marks: [line("l", [{ x: 20, y: 50 }, { x: 140, y: 50 }], { effect: "shadow-hard" })] },
  { name: "line-glow", marks: [line("l", [{ x: 20, y: 80 }, { x: 140, y: 20 }], { effect: "glow-accent" })] },
  {
    name: "clip-rect",
    marks: [box("a", { fill: "radial" }, { clip: { _tag: "Rect", x: 30, y: 35, width: 60, height: 50, radius: 6 } })]
  },
  { name: "clip-ellipse", marks: [box("a", { fill: "linear" }, { clip: ellipse })] },
  {
    name: "clip-outline",
    marks: [box("a", { fill: "stripes" }, { x: 30, y: 15, width: 100, height: 75, clip: star })]
  },
  {
    name: "clip-posed",
    marks: [box("a", { fill: "linear", effect: "shadow-md" }, { clip: ellipse, transform: turned })]
  },
  {
    name: "group-shadow",
    marks: [
      box("a", {}, { group: "g", x: 20, width: 60 }),
      box("b", { fill: "accent" }, { group: "g", x: 90, width: 50 })
    ],
    groups: [{ id: "g", effect: "shadow-md" }]
  },
  {
    name: "group-clip",
    marks: [box("a", { fill: "hatch" }, { group: "g", x: 20, width: 120 })],
    groups: [{ id: "g", clip: ellipse, effect: "glow-accent", transform: [1, 0, 0, 1, 0, 4] }]
  },
  ...(["multiply", "screen", "overlay", "soft-light"] as const).map((mode) => ({
    name: `blend-${mode}`,
    marks: [backdrop, box("a", { fill: "accent", blend: mode })]
  }))
]
const sceneOf = (c: Case): Scene.Scene =>
  Scene.repaint({
    ...Scene.empty(W, H),
    type: "fx",
    title: c.name,
    defs: { fills, effects },
    marks: c.marks,
    ...(c.groups !== undefined && { groups: c.groups })
  }, Look.standard)

// --- resvg: `Png.write`'s picture, and any PNG's pixels read back by drawing it as a picture ----------------------
const files = FileSystem.layerNoop({ readFile: (file) => Effect.sync(() => new Uint8Array(fs.readFileSync(file))) })
const host = Layer.merge(
  Png.layerWasm.pipe(Layer.provide(Layer.merge(files, EffectPath.layer))),
  Text.layerFontsBuiltin
)
const pngOf = (scene: Scene.Scene, scheme: "light" | "dark") =>
  Effect.runPromise(Png.write(scene, { scale: 1, scheme }).pipe(Effect.provide(host)))
/** The case as a video's first frame: held for two frames, so that a layer rests and is pasted from its sprite. */
const frameOf = (scene: Scene.Scene, scheme: "light" | "dark") =>
  Effect.runPromise(
    Effect.map(
      Stream.runHead(Frames.stream({ duration: 40, at: () => scene }, { scheme, format: "png" })),
      (first) => (first._tag === "Some" ? first.value.data : new Uint8Array())
    ).pipe(Effect.provide(host))
  )
const wasm = await import("@resvg/resvg-wasm")
await wasm.initWasm(fs.readFileSync(path.join(ROOT, "node_modules/@resvg/resvg-wasm/index_bg.wasm"))).catch(
  (e: unknown) => {
    if (!String(e).includes("Already initialized")) throw e
  }
)
const rgbaOf = (png: Uint8Array) =>
  new wasm.Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><image width="${W}" height="${H}" `
      + `image-rendering="optimizeSpeed" href="data:image/png;base64,${Buffer.from(png).toString("base64")}"/></svg>`
  ).render().pixels

// --- The live view: `DiagramView` on the server, its defs inline -------------------------------------------------
const viewOf = (scene: Scene.Scene, scheme: "light" | "dark") =>
  Effect.runPromise(Effect.map(
    HtmlServer.renderToHtml(
      Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
        init: () => null,
        update: ($) => $.model,
        view: (h) => DiagramView(h, scene, { scheme })
      }),
      {},
      { budget: 0 }
    ),
    (r) => r.html
  ))

/** The mean difference of a colour channel, and the share of pixels apart by more than 24 in one. */
const apart = (a: Uint8Array, b: Uint8Array) => {
  let [sum, far] = [0, 0]
  for (let i = 0; i < a.length; i += 4) {
    let most = 0
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(a[i + c]! - b[i + c]!)
      sum += d
      most = Math.max(most, d)
    }
    if (most > 24) far++
  }
  const pixels = a.length / 4
  return { mean: sum / (pixels * 3), far: far / pixels }
}

// --- Chrome: each SVG opened as a document, as a browser opens a file ---------------------------------------------
const puppeteer = (await import("puppeteer-core")).default
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ed-fx-chrome-"))
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--hide-scrollbars", "--no-first-run", "--force-color-profile=srgb", `--user-data-dir=${profile}`],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 }
})
fs.mkdirSync(OUT, { recursive: true })
type Apart = ReturnType<typeof apart>
const rows: Array<
  { name: string; scheme: string; resvg: Apart; view: Apart; frames: Apart; same: Apart; literal: Apart }
> = []
try {
  // The view is HTML, written into a page of its own: an SVG document takes no HTML.
  const [page, viewPage, literalPage] = [await browser.newPage(), await browser.newPage(), await browser.newPage()]
  const shoot = (p: typeof page) => p.screenshot({ type: "png", clip: { x: 0, y: 0, width: W, height: H } })
  for (const c of cases) {
    const scene = sceneOf(c)
    for (const scheme of SCHEMES) {
      const svg = Svg.write(scene, { scheme })
      await page.goto(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, { waitUntil: "load" })
      const shot = await shoot(page)
      await viewPage.setContent(`<!doctype html><body style="margin:0">${await viewOf(scene, scheme)}</body>`)
      const viewed = await shoot(viewPage)
      const theirs = await pngOf(scene, scheme)
      const framed = await frameOf(scene, scheme)
      const literal = Svg.write(scene, { scheme, colorMode: "literal" })
      await literalPage.goto(`data:image/svg+xml;base64,${Buffer.from(literal).toString("base64")}`, {
        waitUntil: "load"
      })
      const literalShot = await shoot(literalPage)
      const stem = path.join(OUT, `${c.name}.${scheme}`)
      fs.writeFileSync(`${stem}.svg`, svg)
      fs.writeFileSync(`${stem}.chrome.png`, shot)
      fs.writeFileSync(`${stem}.view.png`, viewed)
      fs.writeFileSync(`${stem}.resvg.png`, theirs)
      fs.writeFileSync(`${stem}.frames.png`, framed)
      const ours = rgbaOf(shot)
      rows.push({
        name: c.name,
        scheme,
        resvg: apart(ours, rgbaOf(theirs)),
        view: apart(ours, rgbaOf(viewed)),
        frames: apart(ours, rgbaOf(framed)),
        same: apart(rgbaOf(theirs), rgbaOf(framed)),
        literal: apart(ours, rgbaOf(literalShot))
      })
    }
  }
} finally {
  await browser.close()
  fs.rmSync(profile, { recursive: true, force: true })
}

// --- The report ---------------------------------------------------------------------------------------------------
const pct = (v: number) => `${(v * 100).toFixed(1)}%`
const worst = (r: (typeof rows)[number]) => Math.max(r.resvg.mean, r.view.mean)
const sorted = rows.toSorted((a, b) => worst(b) - worst(a))
const both = (a: Apart) => `${a.mean.toFixed(2).padStart(6)} ${pct(a.far).padStart(7)}`
const head = (k: string) => k.padEnd(14)
console.log(
  `${"".padEnd(29)} ${head("resvg")} ${head("view")} ${head("frames")} ${head("frames/resvg")} literal (Chrome)`
)
const cols = `${"mean".padStart(6)} ${"> 24".padStart(7)}`
console.log(`${"case".padEnd(22)} ${"scheme".padEnd(6)} ${cols} ${cols} ${cols} ${cols} ${cols}`)
for (const r of sorted) {
  console.log(
    `${r.name.padEnd(22)} ${r.scheme.padEnd(6)} ${both(r.resvg)} ${both(r.view)} ${both(r.frames)} ${both(r.same)} ${
      both(r.literal)
    }`
  )
}
const mean = (k: "resvg" | "view" | "frames" | "same" | "literal") =>
  (rows.reduce((s, r) => s + r[k].mean, 0) / rows.length).toFixed(2)
console.log(
  `\n${rows.length} drawings, mean ${mean("resvg")} to resvg, ${mean("view")} to the view, ${
    mean("frames")
  } to Frames (${mean("same")} from resvg), ${mean("literal")} to literal colours; written to ${OUT}`
)
fs.writeFileSync(path.join(OUT, "fx.json"), JSON.stringify({ chrome: CHROME, rows: sorted }, null, 2))
const cell = (r: (typeof rows)[number]) => {
  const stem = `${r.name}.${r.scheme}`
  return `<figure><figcaption>${stem}: ${r.resvg.mean.toFixed(2)} resvg, ${r.view.mean.toFixed(2)} view</figcaption>`
    + `<img src="${stem}.chrome.png" title="Chrome"><img src="${stem}.resvg.png" title="resvg">`
    + `<img src="${stem}.view.png" title="DiagramView in Chrome"><img src="${stem}.frames.png" title="Frames"></figure>`
}
fs.writeFileSync(
  path.join(OUT, "index.html"),
  `<!doctype html><meta charset="utf-8"><title>Chrome | resvg</title><style>body{font:12px system-ui;margin:16px}`
    + `figure{display:inline-block;margin:0 16px 16px 0}figcaption{margin-bottom:4px}img{margin-right:4px}</style>`
    + `<p>Each case in Chrome (left) and resvg (right), the most apart first.</p>${sorted.map(cell).join("")}`
)
if (MAX !== undefined && sorted.some((r) => worst(r) > MAX)) process.exit(1)
