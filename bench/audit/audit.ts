/**
 * r11's render audit (research/work/r11-look-layout, in s4's version: scripts/measure.ts, harness.js, draw-spike.ts,
 * draw-today.py and analyze-s4.py), as one bun script. It draws each input four ways (plain, and for rooms of 390,
 * 768 and 1440 px; the plain one also in the "dark" and "auto" schemes when the drawer takes a scheme), opens every
 * drawing in headless Chrome through harness.js (contrast, text sizes, overflow, overlap, clipping, faces), and
 * writes audit.json with r11's verdicts:
 *   clean at a width: the drawing made for the room fits it at natural size, no label under 11 px, no word lost
 *   against the plain drawing; contrast per page and OS scheme (light, dark, a light page on a dark OS); faces:
 *   labels overflowing their shape with Verdana, Arial, system-ui and Times forced.
 *
 *   bun bench/audit/audit.ts --out <dir> (--corpus <type> | --inputs <dir of .mmd>) [--limit N]
 *       [--worktree <path>] [--probe <probe.ts>]     draw with a probe's drawAt (default: this worktree, rewrite.ts)
 *       [--today [<worktree>]]                         draw with today's CLI (`draw --room`), as draw-today.py did
 *       [--chrome <path>]                              Chrome (default: bench/local.json `chrome`, else macOS's)
 *       [--skip-draw] [--skip-measure]
 */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { makeContext, probeOf } from "../lib/context.ts"
import { ROOT } from "../lib/workspace.ts"

const argv = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const at = argv.indexOf(name)
  const next = at >= 0 ? argv[at + 1] : undefined
  return next === undefined || next.startsWith("--") ? (at >= 0 ? "" : undefined) : next
}
const home = (p: string): string => path.resolve(p.replace(/^~(?=\/|$)/, os.homedir()))
const local = fs.existsSync(path.join(ROOT, "bench/local.json"))
  ? JSON.parse(fs.readFileSync(path.join(ROOT, "bench/local.json"), "utf8"))
  : {}
const OUT = home(flag("--out") ?? path.join(ROOT, "bench/runs/audit"))
const CHROME = flag("--chrome") || local.chrome || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const FONTS = path.join(ROOT, "packages/effect-diagram/fonts")
const VARIANTS = [["default", undefined], ["room390", 390], ["room768", 768], ["room1440", 1440]] as const

// --- 1. Inputs: Mermaid texts as <out>/inputs/<name>.mmd ----------------------------------------------------------
const inputsDir = path.join(OUT, "inputs")
fs.mkdirSync(inputsDir, { recursive: true })
const limit = Number(flag("--limit") || Infinity)
const corpusType = flag("--corpus")
if (corpusType) {
  const corpus = JSON.parse(fs.readFileSync(path.join(ROOT, "bench/fixtures/corpus.json"), "utf8")).files as Record<
    string,
    Array<string>
  >
  const texts = corpus[`${corpusType}-docs.json`] ?? []
  if (texts.length === 0) throw new Error(`no ${corpusType}-docs.json in the corpus`)
  texts.slice(0, limit).forEach((text, at) =>
    fs.writeFileSync(path.join(inputsDir, `${corpusType}-${String(at).padStart(3, "0")}.mmd`), text)
  )
} else if (flag("--inputs")) {
  const dir = home(flag("--inputs")!)
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".mmd")).sort().slice(0, limit)) {
    fs.copyFileSync(path.join(dir, file), path.join(inputsDir, file))
  }
}
const names = fs.readdirSync(inputsDir).filter((f) => f.endsWith(".mmd")).map((f) => f.slice(0, -4)).sort()
const put = (variant: string, name: string, svg: string): void => {
  fs.mkdirSync(path.join(OUT, "draw", variant), { recursive: true })
  fs.writeFileSync(path.join(OUT, "draw", variant, `${name}.svg`), svg)
}

// --- 2. Draw ----------------------------------------------------------------------------------------------------
const today = argv.includes("--today")
if (!argv.includes("--skip-draw")) {
  const log: Array<unknown> = []
  if (today) {
    const wt = home(flag("--today") || local.pinned || "~/Documents/effect-diagram-pinned-main")
    for (const name of names) {
      for (const [variant, width] of VARIANTS) {
        const out = path.join(OUT, "draw", variant, `${name}.svg`)
        fs.mkdirSync(path.dirname(out), { recursive: true })
        const ran = Bun.spawnSync([
          process.execPath,
          "--conditions=@effect-diagram/source",
          "src/cli/main.ts",
          "draw",
          path.join(inputsDir, `${name}.mmd`),
          ...(width === undefined ? [] : ["--room", String(width)]),
          "-o",
          out
        ], { cwd: wt, stdout: "pipe", stderr: "pipe" })
        log.push({
          name,
          variant,
          width,
          exit: ran.exitCode,
          said: `${ran.stdout.toString()}${ran.stderr.toString()}`.slice(-600)
        })
      }
    }
  } else {
    const worktree = home(flag("--worktree") || ROOT)
    const probeFile = home(flag("--probe") || path.join(ROOT, "bench/probes/rewrite.ts"))
    const config = JSON.parse(fs.readFileSync(path.join(ROOT, "bench/configs/rewrite.json"), "utf8"))
    const ctx = makeContext({
      worktree,
      packageDir: path.resolve(worktree, config.packageDir ?? "."),
      runtime: "bun",
      from: "source",
      conditions: config.sourceConditions ?? []
    })
    const probe = probeOf(await import(probeFile))
    if (probe.drawAt === undefined) throw new Error(`${probeFile} has no drawAt`)
    const drawAt = await probe.drawAt(ctx).catch((error: unknown) => {
      if (error instanceof Error && error.name === "Unsupported") {
        console.log(`audit: unsupported, nothing to draw yet (${error.message})`)
        process.exit(0)
      }
      throw error
    })
    for (const name of names) {
      const text = fs.readFileSync(path.join(inputsDir, `${name}.mmd`), "utf8")
      for (const [variant, width] of VARIANTS) {
        const drawn = drawAt(text, width === undefined ? {} : { width })
        if (drawn === undefined) {
          log.push({ name, variant, width, drawn: false })
          continue
        }
        put(variant, name, drawn.svg)
        if (variant === "default") {
          for (const scheme of ["dark", "auto"] as const) {
            const other = drawAt(text, { scheme })
            if (other !== undefined) put(scheme, name, other.svg)
          }
        }
        log.push({ name, variant, width, form: drawn.form ?? null, problems: drawn.problems ?? [] })
      }
    }
  }
  fs.writeFileSync(path.join(OUT, "draw/log.json"), `${JSON.stringify(log, null, 1)}\n`)
  console.log(`audit: ${names.length} inputs drawn ${VARIANTS.length} ways into ${path.join(OUT, "draw")}`)
}
const drawnNames = fs.existsSync(path.join(OUT, "draw/default"))
  ? fs.readdirSync(path.join(OUT, "draw/default")).filter((f) => f.endsWith(".svg")).map((f) => f.slice(0, -4)).sort()
  : []

// --- 3. Measure in Chrome (s4's measure.ts) ---------------------------------------------------------------------
const rawFile = path.join(OUT, "metrics-raw.json")
if (!argv.includes("--skip-measure")) {
  const puppeteer = (await import("puppeteer-core")).default
  const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;padding:0} .c{margin:0 0 48px 0} .fit svg{width:100%;height:auto;display:block} .nat{overflow-x:auto} .nat svg{display:block}
</style></head><body><div id="root"></div><script src="/harness.js"></script></body></html>`
  const server = Bun.serve({
    port: 0,
    fetch(req) {
      const p = new URL(req.url).pathname
      if (p === "/h") return new Response(PAGE, { headers: { "content-type": "text/html" } })
      if (p === "/harness.js") {
        return new Response(Bun.file(path.join(import.meta.dirname, "harness.js")), {
          headers: { "content-type": "text/javascript" }
        })
      }
      if (p.startsWith("/draw/")) {
        return new Response(Bun.file(path.join(OUT, decodeURIComponent(p))), {
          headers: { "content-type": "image/svg+xml" }
        })
      }
      if (p.startsWith("/fonts/")) {
        return new Response(Bun.file(path.join(FONTS, p.slice(7))), { headers: { "content-type": "font/woff2" } })
      }
      return new Response("no", { status: 404 })
    }
  })
  const C = (key: string, variant: string, width: number, mode: "fit" | "nat") => ({ key, variant, width, mode })
  const ALL = [390, 768, 1440].flatMap((
    w
  ) => [
    C(`d${w}f`, "default", w, "fit"),
    C(`d${w}n`, "default", w, "nat"),
    C(`r${w}f`, `room${w}`, w, "fit"),
    C(`r${w}n`, `room${w}`, w, "nat")
  ])
  const ONE = [C("d1440n", "default", 1440, "nat")]
  const forceFont = !today
  const light = { scheme: "light", pageBg: "#ffffff", pageBgRgb: "rgb(255, 255, 255)" }
  const dark = { scheme: "dark", pageBg: "#18181b", pageBgRgb: "rgb(24, 24, 27)" }
  const RUNS: Array<any> = [
    {
      run: "light_geist",
      font: "geist",
      ...light,
      containers: ALL,
      deep: ["d1440n", "r390n", "r768n"],
      shots: [],
      empty: []
    },
    { run: "light_system", font: "system", ...light, containers: ALL, deep: ["d1440n", "r390n"], shots: [], empty: [] },
    ...["system-ui", "Arial", "Verdana", "Times New Roman"].map((edFont) => ({
      run: `light_${edFont === "system-ui" ? "systemui" : edFont.split(" ")[0]!.toLowerCase()}`,
      font: "geist",
      edFont,
      forceFont,
      ...light,
      containers: ONE,
      deep: ["d1440n"],
      shots: [],
      empty: []
    })),
    { run: "dark_geist", font: "geist", ...dark, containers: ONE, deep: ["d1440n"], shots: [], empty: [] },
    {
      run: "mismatch_geist",
      font: "geist",
      ...dark,
      pageBg: "#ffffff",
      pageBgRgb: "rgb(255, 255, 255)",
      containers: ONE,
      deep: ["d1440n"],
      shots: [],
      empty: []
    }
  ]
  if (fs.existsSync(path.join(OUT, "draw/dark"))) {
    RUNS.push(
      {
        run: "dark_explicit",
        font: "geist",
        ...dark,
        containers: [C("d1440n", "dark", 1440, "nat")],
        deep: ["d1440n"],
        shots: [],
        empty: []
      },
      {
        run: "dark_auto",
        font: "geist",
        ...dark,
        containers: [C("d1440n", "auto", 1440, "nat")],
        deep: ["d1440n"],
        shots: [],
        empty: []
      },
      {
        run: "mismatch_auto",
        font: "geist",
        ...dark,
        pageBg: "#ffffff",
        pageBgRgb: "rgb(255, 255, 255)",
        containers: [C("d1440n", "auto", 1440, "nat")],
        deep: ["d1440n"],
        shots: [],
        empty: []
      }
    )
  }
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ed-audit-chrome-"))
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--hide-scrollbars", "--no-first-run", `--user-data-dir=${profile}`],
    defaultViewport: { width: 1500, height: 1000, deviceScaleFactor: 1 }
  })
  const out: Record<string, any> = {}
  const t0 = performance.now()
  const load0 = os.loadavg()
  const one = async (name: string, spec: any) => {
    const page = await browser.newPage()
    await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: spec.scheme }])
    await page.goto(`http://localhost:${server.port}/h`, { waitUntil: "load" })
    const status = await page.evaluate((s: any) => (window as any).setup(s), { ...spec, name })
    const measures = await page.evaluate(() => (window as any).measureAll())
    await page.close()
    return { status, measures }
  }
  const queue = drawnNames.flatMap((n) => RUNS.map((s) => [n, s] as const))
  let next = 0
  const worker = async () => {
    while (next < queue.length) {
      const [n, s] = queue[next++]!
      try {
        ;(out[n] ??= {})[s.run] = await one(n, s)
      } catch (error) {
        ;(out[n] ??= {})[s.run] = { error: String(error) }
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  await browser.close()
  server.stop()
  fs.rmSync(profile, { recursive: true, force: true })
  fs.writeFileSync(
    rawFile,
    JSON.stringify(
      {
        measuredAt: new Date().toISOString(),
        chrome: CHROME,
        load: { start: load0, end: os.loadavg() },
        ms: Math.round(performance.now() - t0),
        diagrams: out
      },
      null,
      1
    )
  )
  console.log(
    `audit: ${drawnNames.length} drawings, ${queue.length} page runs in Chrome, ${
      Math.round(performance.now() - t0)
    } ms`
  )
}

// --- 4. Analyze (analyze-s4.py) ---------------------------------------------------------------------------------
const unescape = (s: string): string =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&")
const texts = (file: string): Array<Array<string>> => {
  if (!fs.existsSync(file)) return []
  const s = fs.readFileSync(file, "utf8")
  return [...s.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map(([, t]) => {
    const spans = [...t!.matchAll(/<tspan\b[^>]*>([\s\S]*?)<\/tspan>/g)].map(([, x]) =>
      unescape(x!.replace(/<[^>]+>/g, ""))
    )
    return spans.length > 0 ? spans : [unescape(t!.replace(/<[^>]+>/g, ""))]
  })
}
const words = (tx: Array<Array<string>>): Map<string, number> => {
  const m = new Map<string, number>()
  for (const parts of tx) for (const w of parts.join(" ").split(/\s+/).filter(Boolean)) m.set(w, (m.get(w) ?? 0) + 1)
  return m
}
const NUM = /^[-+]?[\d.,]+[%kKMB]?$/
const lossOf = (name: string, room: number) => {
  const base = words(texts(path.join(OUT, "draw/default", `${name}.svg`)))
  const got = words(texts(path.join(OUT, `draw/room${room}`, `${name}.svg`)))
  const lost: Array<string> = []
  for (const [w, k] of base) for (let i = 0; i < k - (got.get(w) ?? 0); i++) lost.push(w)
  return { lost: lost.length, lostNumbers: lost.filter((w) => NUM.test(w)).length, lostSample: lost.slice(0, 12) }
}
const raw = JSON.parse(fs.readFileSync(rawFile, "utf8"))
const byKey = (ms: Array<any>): Record<string, any> => Object.fromEntries(ms.map((m) => [m.key, m]))
const contrastOf = (m: any) => ({
  texts: m.contrast.text.n,
  textUnder4_5: m.contrast.text.under4_5,
  textMin: m.contrast.text.wcag.min,
  lines: m.contrast.lines.n,
  linesUnder3: m.contrast.lines.under3
})
const D: Record<string, any> = {}
const errors: Array<string> = []
for (const [name, runs] of Object.entries(raw.diagrams as Record<string, any>)) {
  const bad = Object.entries(runs).filter(([, v]: any) => v.error !== undefined).map(([k]) => k)
  if (bad.length > 0) {
    errors.push(`${name}: ${bad.join(", ")}`)
    continue
  }
  const g = byKey(runs.light_geist.measures)
  const d: any = { widths: {}, contrast: {}, faces: {} }
  for (const w of [390, 768, 1440]) {
    const rn = g[`r${w}n`]
    const L = lossOf(name, w)
    const over = Math.max(0, rn.scrollWidth - w)
    d.widths[w] = {
      overflowPx: over,
      natTextMin: rn.size.min,
      lost: L.lost,
      lostNumbers: L.lostNumbers,
      lostSample: L.lostSample,
      clean: over === 0 && rn.size.min >= 11 && L.lost === 0
    }
  }
  for (
    const [label, run, key] of [
      ["light", "light_geist", "d1440n"],
      ["dark", "dark_geist", "d1440n"],
      ["mismatch", "mismatch_geist", "d1440n"],
      ["darkExplicit", "dark_explicit", "d1440n"],
      ["darkAuto", "dark_auto", "d1440n"],
      ["mismatchAuto", "mismatch_auto", "d1440n"]
    ] as const
  ) {
    if (runs[run] !== undefined) d.contrast[label] = contrastOf(byKey(runs[run].measures)[key])
  }
  for (const run of ["light_systemui", "light_arial", "light_verdana", "light_times"]) {
    const m = runs[run].measures[0]
    d.faces[run.split("_")[1]!] = {
      widthRatio: m.widthRatio,
      overflow: m.overflow.count,
      overlap: m.overlap.count,
      clipped: m.clipped.count
    }
  }
  const G = g.d1440n
  d.geist = { overflow: G.overflow.count, overlap: G.overlap.count, clipped: G.clipped.count }
  D[name] = d
}
const all = Object.values(D)
const summary: Record<string, unknown> = { diagrams: all.length, errors: errors.length }
for (const w of [390, 768, 1440]) {
  summary[`clean${w}`] = all.filter((d) => d.widths[w].clean).length
  summary[`wider${w}`] = all.filter((d) => d.widths[w].overflowPx > 0).length
  summary[`under11_${w}`] = all.filter((d) => d.widths[w].natTextMin < 11).length
  summary[`lostWords${w}`] = all.reduce((s, d) => s + d.widths[w].lost, 0)
}
for (const label of ["light", "dark", "mismatch", "darkExplicit", "darkAuto", "mismatchAuto"]) {
  const cs = all.map((d) => d.contrast[label]).filter(Boolean)
  if (cs.length > 0) {
    summary[`contrast_${label}`] = {
      textUnder4_5: cs.reduce((s, c) => s + c.textUnder4_5, 0),
      texts: cs.reduce((s, c) => s + c.texts, 0),
      linesUnder3: cs.reduce((s, c) => s + c.linesUnder3, 0),
      lines: cs.reduce((s, c) => s + c.lines, 0),
      minText: Math.min(...cs.map((c) => c.textMin))
    }
  }
}
for (const face of ["verdana", "arial", "systemui", "times"]) {
  summary[`face_${face}`] = {
    overflowLabels: all.reduce((s, d) => s + d.faces[face].overflow, 0),
    overflowDrawings: all.filter((d) => d.faces[face].overflow > 0).length,
    overlapPairs: all.reduce((s, d) => s + d.faces[face].overlap, 0)
  }
}
summary.geist = {
  overflow: all.reduce((s, d) => s + d.geist.overflow, 0),
  overlap: all.reduce((s, d) => s + d.geist.overlap, 0),
  clipped: all.reduce((s, d) => s + d.geist.clipped, 0)
}
fs.writeFileSync(
  path.join(OUT, "audit.json"),
  `${
    JSON.stringify({ load: raw.load, measuredAt: raw.measuredAt, ms: raw.ms, errors, summary, diagrams: D }, null, 1)
  }\n`
)
console.log(JSON.stringify(summary, null, 1))
