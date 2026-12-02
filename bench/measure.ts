/**
 * The yardstick: research/baseline/measure.ts, ported into the repository in step 1. One run measures one worktree
 * (the rewrite, or today's main in its pinned worktree) and writes one JSON file.
 *
 *   bun bench/measure.ts --worktree <path> --probe <probe.ts> --out <file.json>
 *       [--config <config.json>] [--only loc,bytes,...] [--quick] [--types flowchart,pie] [--tmp <dir>] [--keep-tmp]
 *
 * --config defaults to <probe name>.json beside the probe, then ../configs/<probe name>.json from the probe's folder
 *   (probes/today.ts finds configs/today.json), else built-in defaults (research/baseline/README.md lists them).
 * --only takes measure names, or `generic` (loc, examples, exports, bytes, tests, ready) or `probe` (layout, drag,
 *   typeDraw, elements, heap, firstDraw, firstBoard, hot). --quick: fewer runs, no ready, no dist builds, no node hot
 *   rows, no typeDraw warm rule. --types limits typeDraw to the named types (today's names).
 * Changes from the research harness: lines by bench/lib/loc.ts (the bun port of loc.py), TypeScript 5.9 from the
 * workspace, gzip at level 6 named (bench/lib/bytes.ts), the layout timed fresh as well, typeDraw's early calls and
 * warm rule, the drag percentiles of s1's p95.ts, and r5's hot paths (`hot`: check, draw, paint, textWraps,
 * boardFirstHtml and parse, on bun and on node, with the bytes one draw allocates).
 */
import { createHash } from "node:crypto"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { build, OUTSIDE } from "./lib/bytes.ts"
import { exportTarget } from "./lib/context.ts"
import { formatHeadline, headline } from "./lib/headline.ts"
import { countTree } from "./lib/loc.ts"
import { typescript } from "./lib/ts.ts"

const HERE = import.meta.dir
const TOOL_VERSION = 2
const ALL = [
  "loc",
  "examples",
  "exports",
  "bytes",
  "layout",
  "drag",
  "typeDraw",
  "elements",
  "heap",
  "firstDraw",
  "firstBoard",
  "hot",
  "motion",
  "tests",
  "ready"
] as const
type MeasureName = (typeof ALL)[number]
const GROUPS: Record<string, ReadonlyArray<MeasureName>> = {
  generic: ["loc", "examples", "exports", "bytes", "tests", "ready"],
  probe: ["layout", "drag", "typeDraw", "elements", "heap", "firstDraw", "firstBoard", "hot", "motion"]
}
const HOT_PATHS = ["check", "draw", "paint", "textWraps", "boardFirstHtml", "parse"] as const

// ---------------------------------------------------------------------------------------------------------------
// Arguments and config
// ---------------------------------------------------------------------------------------------------------------

const argv = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const at = argv.indexOf(name)
  return at >= 0 ? argv[at + 1] : undefined
}
const has = (name: string): boolean => argv.includes(name)
const home = (p: string): string => p.replace(/^~(?=\/|$)/, os.homedir())
const usage =
  "usage: bun bench/measure.ts --worktree <path> --probe <probe.ts> --out <file.json> [--config <cfg.json>] [--only a,b] [--quick] [--types a,b] [--tmp <dir>] [--keep-tmp]"

const worktreeArg = flag("--worktree")
const outArg = flag("--out")
if (worktreeArg === undefined || outArg === undefined) {
  console.error(usage)
  process.exit(2)
}
const worktree = fs.realpathSync(path.resolve(home(worktreeArg)))
const outFile = path.resolve(home(outArg))
const quick = has("--quick")
const probeArg = flag("--probe")

interface Generated {
  readonly file: string
  readonly generator?: string
  /** For a file generated only above a marker line: the marker (the line and everything above it are generated). */
  readonly through?: string
}
interface FixtureRow {
  readonly name: string
  readonly entry?: string
  readonly file: string
  readonly first?: boolean
}
interface FirstRun {
  readonly runtime: "bun" | "node"
  readonly from: "source" | "dist"
  readonly flags?: ReadonlyArray<string>
}
interface Config {
  readonly name?: string
  readonly note?: string
  readonly probe?: string
  readonly packageDir?: string
  readonly scriptsDir?: string
  readonly sourceConditions?: ReadonlyArray<string>
  readonly loc?: {
    readonly src?: string
    readonly groups?: ReadonlyArray<string>
    readonly autoGroups?: ReadonlyArray<string>
    readonly generated?: ReadonlyArray<Generated>
  }
  readonly bytes?: {
    readonly external?: ReadonlyArray<string>
    readonly budgets?: string
    readonly fixtures?: ReadonlyArray<FixtureRow>
    readonly outside?: Readonly<Record<string, string>>
  }
  readonly exports?: { readonly skip?: ReadonlyArray<string> }
  readonly examples?: {
    readonly dir?: string
    readonly importSpecifiers?: ReadonlyArray<string>
    readonly moduleFile?: string
    readonly patterns?: ReadonlyArray<string>
    readonly mermaid?: boolean
  }
  readonly tests?: { readonly dirs?: ReadonlyArray<string>; readonly pattern?: string; readonly script?: string }
  readonly ready?: { readonly script?: string }
  readonly first?: {
    readonly runs?: ReadonlyArray<FirstRun>
    readonly quickRuns?: ReadonlyArray<FirstRun>
    readonly spawns?: number
    readonly build?: string
  }
  /** r5's hot paths: also on node (the consumer runtime the budgets' node rows name), with draw's allocation. */
  readonly hot?: { readonly node?: boolean; readonly nodeFlags?: ReadonlyArray<string> }
}

// The config: --config, else <name>.json beside the probe, else configs/<name>.json beside the probe's folder (how
// probes/today.ts finds configs/today.json), else the defaults below.
const configArg = flag("--config")
const autoConfig = (() => {
  if (probeArg === undefined) return undefined
  const probePath = path.resolve(home(probeArg))
  const name = path.basename(probePath).replace(/\.[^.]+$/, "")
  return [
    path.join(path.dirname(probePath), `${name}.json`),
    path.join(path.dirname(probePath), "..", "configs", `${name}.json`)
  ].find((file) => fs.existsSync(file))
})()
const configFile = configArg !== undefined ? path.resolve(home(configArg)) : autoConfig
const config: Config = configFile === undefined ? {} : JSON.parse(fs.readFileSync(configFile, "utf8"))
const probeFile = probeArg !== undefined
  ? path.resolve(home(probeArg))
  : config.probe !== undefined && configFile !== undefined
  ? path.resolve(path.dirname(configFile), config.probe)
  : undefined

const packageDir = path.resolve(worktree, config.packageDir ?? ".")
const scriptsDir = path.resolve(worktree, config.scriptsDir ?? ".")
const pkg = JSON.parse(fs.readFileSync(path.join(packageDir, "package.json"), "utf8"))

/** The package's source conditions: the config's, or every custom condition in `exports` ending in /source. */
const sourceConditions: ReadonlyArray<string> = config.sourceConditions ?? (() => {
  const found = new Set<string>()
  const walk = (value: unknown): void => {
    if (value === null || typeof value !== "object") return
    for (const [key, item] of Object.entries(value)) {
      if (key.endsWith("/source")) found.add(key)
      walk(item)
    }
  }
  walk(pkg.exports)
  return [...found]
})()

const onlyArg = flag("--only")
const selected: ReadonlyArray<MeasureName> = (() => {
  if (onlyArg === undefined) return ALL.filter((name) => !(quick && name === "ready"))
  const asked: ReadonlyArray<string> = onlyArg.split(",").map((s) => s.trim()).filter(Boolean).flatMap((
    name
  ): ReadonlyArray<string> => GROUPS[name] ?? [name])
  for (const name of asked) {
    if (!(ALL as ReadonlyArray<string>).includes(name)) {
      throw new Error(`unknown measure ${name}: one of ${ALL.join(", ")}, generic, probe`)
    }
  }
  return ALL.filter((name) => asked.includes(name))
})()

const tmpRoot = path.resolve(home(flag("--tmp") ?? path.join(os.tmpdir(), "ed-measure")))
const tmp = path.join(tmpRoot, `run-${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}`)
fs.mkdirSync(tmp, { recursive: true })
const fixturesDir = path.join(HERE, "fixtures")

// ---------------------------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------------------------

const sha256 = (text: string | Uint8Array): string => createHash("sha256").update(text).digest("hex")
const readJson = (file: string): any => JSON.parse(fs.readFileSync(file, "utf8"))
const sh = (cmd: ReadonlyArray<string>, cwd = worktree): { code: number; out: string; err: string } => {
  const run = Bun.spawnSync([...cmd], { cwd, stdout: "pipe", stderr: "pipe" })
  return { code: run.exitCode ?? -1, out: run.stdout.toString(), err: run.stderr.toString() }
}
const median = (values: ReadonlyArray<number>): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length === 0
    ? NaN
    : sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2
}
const spread = (values: ReadonlyArray<number>) => {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))] ?? NaN
  return {
    n: sorted.length,
    min: sorted[0] ?? NaN,
    p25: at(0.25),
    p75: at(0.75),
    max: sorted[sorted.length - 1] ?? NaN
  }
}
const round = (value: number, digits = 3): number => Number(value.toFixed(digits))
const tail = (text: string, lines = 30): string => text.split("\n").slice(-lines).join("\n")
const walkFiles = (dir: string, keep: (file: string) => boolean): Array<string> => {
  const out: Array<string> = []
  if (!fs.existsSync(dir)) return out
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (ent.name === "node_modules" || ent.name === "dist" || ent.name.startsWith(".")) continue
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) out.push(...walkFiles(full, keep))
    else if (ent.isFile() && keep(full)) out.push(full)
  }
  return out
}
const rel = (file: string, from = worktree): string => path.relative(from, file)
const log = (line: string): void => {
  process.stdout.write(`${line}\n`)
}
const typesArg = flag("--types")?.split(",").map((s) => s.trim()).filter(Boolean)

// ---------------------------------------------------------------------------------------------------------------
// Machine, worktree and fixtures
// ---------------------------------------------------------------------------------------------------------------

const sysctl = (key: string): string | undefined => {
  const run = sh(["sysctl", "-n", key])
  return run.code === 0 ? run.out.trim() : undefined
}
const machine = () => {
  const darwin = process.platform === "darwin"
  const batt = darwin ? sh(["pmset", "-g", "batt"]).out : ""
  const source = /Now drawing from '([^']+)'/.exec(batt)?.[1]
  const node = sh(["node", "--version"])
  return {
    hostname: os.hostname(),
    cpu: (darwin ? sysctl("machdep.cpu.brand_string") : undefined) ?? os.cpus()[0]?.model,
    cores: {
      logical: os.cpus().length,
      performance: darwin ? Number(sysctl("hw.perflevel0.physicalcpu") ?? NaN) : null,
      efficiency: darwin ? Number(sysctl("hw.perflevel1.physicalcpu") ?? NaN) : null
    },
    memoryBytes: os.totalmem(),
    os: darwin
      ? `${sh(["sw_vers", "-productName"]).out.trim()} ${sh(["sw_vers", "-productVersion"]).out.trim()} (${
        sh(["sw_vers", "-buildVersion"]).out.trim()
      })`
      : `${os.type()} ${os.release()}`,
    arch: process.arch,
    bun: `${Bun.version} (${Bun.revision.slice(0, 9)})`,
    node: node.code === 0 ? node.out.trim() : null,
    paths: { bun: process.execPath, node: Bun.which("node") },
    power: darwin
      ? {
        source: source ?? null,
        onBattery: source === "Battery Power",
        battery: (/\t(\d+%;[^\n]*)/.exec(batt)?.[1] ?? "").trim()
      }
      : null
  }
}

const gitState = () => {
  const head = sh(["git", "-C", worktree, "rev-parse", "HEAD"])
  if (head.code !== 0) return { sha: null, dirty: null, changed: [], untracked: 0 }
  const tracked = sh(["git", "-C", worktree, "status", "--porcelain", "--untracked-files=no"]).out.split("\n").filter(
    Boolean
  )
  const untracked = sh(["git", "-C", worktree, "status", "--porcelain", "--untracked-files=all"]).out.split("\n")
    .filter((line) => line.startsWith("??"))
  const branch = sh(["git", "-C", worktree, "rev-parse", "--abbrev-ref", "HEAD"]).out.trim()
  return {
    sha: head.out.trim(),
    branch,
    dirty: tracked.length > 0,
    changed: tracked.slice(0, 50),
    untracked: untracked.length
  }
}

const verifyFixtures = () => {
  const manifest = readJson(path.join(fixturesDir, "manifest.json"))
  const files = Object.entries(manifest.files as Record<string, { sha256: string; bytes: number }>).map(
    ([name, want]) => {
      const text = fs.readFileSync(path.join(fixturesDir, name))
      return { name, sha256: sha256(text), bytes: text.length, matches: sha256(text) === want.sha256 }
    }
  )
  return { from: `${manifest.repo} ${manifest.sha}`, files, ok: files.every((f) => f.matches) }
}

// ---------------------------------------------------------------------------------------------------------------
// A. Generic measures
// ---------------------------------------------------------------------------------------------------------------

/** loc.py's method over one folder, by its bun port: { total, dirs, files } (code = total - blank - comment-only). */
const locOf = (root: string, sub: string, depth = 1): any => countTree(root, [sub], depth)
const pickCounts = (c: any) => ({ files: c.files, total: c.total, code: c.code, comment: c.comment, blank: c.blank })

const measureLoc = async () => {
  const srcDir = config.loc?.src ?? "src"
  const groups = [...(config.loc?.groups ?? ["src", "test", "examples", "bench", "scripts", "lint"])]
  for (const glob of config.loc?.autoGroups ?? ["apps/*", "packages/*"]) {
    const [head] = glob.split("/*")
    const base = path.join(worktree, head!)
    if (!fs.existsSync(base)) continue
    for (const ent of fs.readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ent.isDirectory() && ent.name !== "node_modules") groups.push(`${head}/${ent.name}`)
    }
  }
  const byGroup: Record<string, any> = {}
  let srcFiles: Record<string, any> = {}
  for (const group of groups) {
    if (!fs.existsSync(path.join(worktree, group))) {
      byGroup[group] = { missing: true }
      continue
    }
    const found = locOf(worktree, group, 1)
    const bytes = Object.keys(found.files).reduce(
      (sum: number, file: string) => sum + fs.statSync(path.join(worktree, file)).size,
      0
    )
    byGroup[group] = {
      ...pickCounts(found.total),
      bytes,
      dirs: Object.fromEntries(Object.entries(found.dirs).map(([k, v]) => [k, pickCounts(v)]))
    }
    if (group === srcDir) srcFiles = found.files
  }
  // Generated files: each must exist, and its generator must exist and name it (by path or file name).
  const generated = (config.loc?.generated ?? []).map((entry) => {
    const full = path.join(worktree, entry.file)
    const exists = fs.existsSync(full)
    const generatorText = entry.generator !== undefined && fs.existsSync(path.join(worktree, entry.generator))
      ? fs.readFileSync(path.join(worktree, entry.generator), "utf8")
      : undefined
    const base = path.basename(entry.file)
    const tailOfPath = entry.file.split("/").slice(-2).join("/")
    const named = generatorText !== undefined && (generatorText.includes(tailOfPath) || generatorText.includes(base))
    const whole = srcFiles[rel(full)] ?? (exists ? locOf(worktree, entry.file, 0).files[entry.file] : undefined)
    let generatedPart = whole
    let handPart: any = { total: 0, blank: 0, comment: 0, code: 0 }
    if (exists && entry.through !== undefined) {
      const text = fs.readFileSync(full, "utf8")
      const at = text.indexOf(entry.through)
      if (at < 0) throw new Error(`${entry.file} has no marker ${entry.through}`)
      const cut = at + entry.through.length
      const ext = path.extname(entry.file)
      const dir = fs.mkdtempSync(path.join(tmp, "part-"))
      fs.writeFileSync(path.join(dir, `head${ext}`), text.slice(0, cut))
      fs.writeFileSync(path.join(dir, `tail${ext}`), text.slice(cut).replace(/^\r?\n/, ""))
      const parts = locOf(dir, ".", 0).files
      generatedPart = parts[`head${ext}`]
      handPart = parts[`tail${ext}`]
    }
    return {
      file: entry.file,
      generator: entry.generator ?? null,
      exists,
      generatorNamesIt: named,
      partial: entry.through !== undefined
        ? { marker: entry.through, generated: generatedPart, handWritten: handPart }
        : null,
      counts: whole ?? null
    }
  })
  const src = byGroup[srcDir]
  const sum = (rows: ReadonlyArray<any>, key: "files" | "total" | "code" | "comment" | "blank") =>
    rows.reduce((s, r) => s + (r?.[key] ?? 0), 0)
  const genWhole = generated.filter((g) => g.counts !== null).map((g) => ({ files: 1, ...g.counts }))
  const genOnly = generated.filter((g) => g.counts !== null).map((
    g
  ) => (g.partial === null ? { files: 1, ...g.counts } : { files: 0, ...g.partial.generated }))
  const minus = (rows: ReadonlyArray<any>) =>
    src?.missing
      ? null
      : {
        files: src.files - sum(rows, "files"),
        total: src.total - sum(rows, "total"),
        code: src.code - sum(rows, "code"),
        comment: src.comment - sum(rows, "comment"),
        blank: src.blank - sum(rows, "blank")
      }
  const largest = Object.entries(srcFiles)
    .map(([file, c]: [string, any]) => ({ file, code: c.code, total: c.total }))
    .sort((a, b) => b.code - a.code)
    .slice(0, 15)
  return {
    status: "ok",
    method:
      "bench/lib/loc.ts, the bun port of research/tools/loc.py: code = total - blank - comment-only lines (strings tracked); .ts .tsx .mts .cts .js .mjs .cjs .css, not .d.ts, node_modules or dist. Per folder at depth 1; files directly in a folder count under the folder.",
    groups: byGroup,
    allSrc: src?.missing ? null : pickCounts(src),
    handWrittenSrc: minus(genOnly),
    handWrittenSrcWholeFiles: minus(genWhole),
    handWrittenNote:
      "handWrittenSrc subtracts each generated file, and for a file generated only above a marker (board.css) only the part above it; handWrittenSrcWholeFiles subtracts every listed file whole.",
    generated,
    largestSrcFiles: largest,
    srcFiles
  }
}

/** Parsed with TypeScript: imports, string and template texts, and the file's text without comments. */
const parseFile = async (file: string) => {
  const ts = await typescript()
  const text = fs.readFileSync(file, "utf8")
  const kind = file.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : file.endsWith(".jsx")
    ? ts.ScriptKind.JSX
    : file.match(/\.[mc]?js$/)
    ? ts.ScriptKind.JS
    : ts.ScriptKind.TS
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
  const imports: Array<{ specifier: string; named: Array<string>; namespace?: string; default?: string }> = []
  const strings: Array<string> = []
  const calls: Array<string> = []
  const visit = (node: any): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause
      const named: Array<string> = []
      let namespace: string | undefined
      let def: string | undefined
      if (clause?.name) def = clause.name.text
      const bindings = clause?.namedBindings
      if (bindings && ts.isNamespaceImport(bindings)) namespace = bindings.name.text
      if (bindings && ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) named.push((el.propertyName ?? el.name).text)
      }
      imports.push({
        specifier: node.moduleSpecifier.text,
        named,
        ...(namespace ? { namespace } : {}),
        ...(def ? { default: def } : {})
      })
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const named: Array<string> = []
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const el of node.exportClause.elements) named.push((el.propertyName ?? el.name).text)
      }
      imports.push({
        specifier: node.moduleSpecifier.text,
        named,
        ...(node.exportClause && ts.isNamespaceExport(node.exportClause)
          ? { namespace: node.exportClause.name.text }
          : {})
      })
    }
    if (node.kind === ts.SyntaxKind.ImportKeyword && ts.isCallExpression(node.parent)) {
      const arg = node.parent.arguments[0]
      if (arg && ts.isStringLiteral(arg)) imports.push({ specifier: arg.text, named: [] })
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) strings.push(node.text)
    else if (ts.isTemplateExpression(node)) {
      strings.push(node.head.text + node.templateSpans.map((span: any) => `\${}${span.literal.text}`).join(""))
    }
    if (ts.isCallExpression(node)) {
      let callee = node.expression
      const chain: Array<string> = []
      while (ts.isPropertyAccessExpression(callee)) {
        chain.unshift(callee.name.text)
        callee = callee.expression
      }
      if (ts.isIdentifier(callee) && (callee.text === "it" || callee.text === "test")) {
        calls.push([callee.text, ...chain].join("."))
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return { text, imports, strings, calls }
}

/** A Mermaid text's first line: past a `---` front matter block, `%%` lines and blank lines. Needs two lines or more. */
const mermaidHeader = (text: string): string | undefined => {
  const lines = text.split("\n")
  if (lines.length < 2) return undefined
  let at = 0
  while (at < lines.length && lines[at]!.trim() === "") at++
  if (lines[at]?.trim() === "---") {
    at++
    while (at < lines.length && lines[at]!.trim() !== "---") at++
    at++
  }
  while (at < lines.length && (lines[at]!.trim() === "" || lines[at]!.trim().startsWith("%%"))) at++
  return lines[at]
}

const measureExamples = async () => {
  const types = readJson(path.join(fixturesDir, "types.json")).types as ReadonlyArray<
    { module: string; name: string; keywords: ReadonlyArray<{ source: string; flags: string }> }
  >
  const exDir = path.join(worktree, config.examples?.dir ?? "examples")
  if (!fs.existsSync(exDir)) return { status: "unsupported", reason: `no ${rel(exDir)}` }
  const files = walkFiles(exDir, (file) => /\.(tsx?|jsx?|mjs|cjs)$/.test(file) && !file.endsWith(".d.ts"))
  const importSpecs = (config.examples?.importSpecifiers ?? []).map((s) => new RegExp(s))
  const moduleFile = config.examples?.moduleFile
  const patterns = config.examples?.patterns ?? []
  const useMermaid = config.examples?.mermaid ?? true
  const parsed = new Map<string, Awaited<ReturnType<typeof parseFile>>>()
  for (const file of files) parsed.set(file, await parseFile(file))
  const fill = (template: string, t: { module: string; name: string }): string =>
    template.split("{Module}").join(t.module).split("{name}").join(t.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  const uses = (file: string, t: (typeof types)[number]): Array<string> => {
    const p = parsed.get(file)!
    const why: Array<string> = []
    for (const imp of p.imports) {
      if (importSpecs.some((re) => re.test(imp.specifier)) && imp.named.includes(t.module)) {
        why.push(`imports ${t.module} from ${imp.specifier}`)
      }
      if (moduleFile !== undefined && new RegExp(fill(moduleFile, t)).test(imp.specifier)) {
        why.push(`imports ${imp.specifier}`)
      }
    }
    if (useMermaid) {
      const regexes = t.keywords.map((k) => new RegExp(k.source, k.flags))
      for (const s of p.strings) {
        const header = mermaidHeader(s)
        if (header !== undefined && regexes.some((re) => re.test(header))) {
          why.push(`Mermaid text: ${header.trim().slice(0, 40)}`)
          break
        }
      }
    }
    for (const pattern of patterns) {
      if (new RegExp(fill(pattern, t)).test(p.text)) why.push(`matches ${fill(pattern, t)}`)
    }
    return why
  }
  // Each file's relative imports inside the folder, for what a file reaches through the examples it imports.
  const resolveLocal = (from: string, spec: string): string | undefined => {
    if (!spec.startsWith(".")) return undefined
    const base = path.resolve(path.dirname(from), spec)
    for (const cand of [base, base.replace(/\.js$/, ".ts"), `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
      if (parsed.has(cand)) return cand
    }
    return undefined
  }
  const edges = new Map(
    files.map((file) => [
      file,
      parsed.get(file)!.imports.map((imp) => resolveLocal(file, imp.specifier)).filter((x): x is string =>
        x !== undefined
      )
    ])
  )
  const direct = new Map(
    files.map((file) => [file, new Set(types.filter((t) => uses(file, t).length > 0).map((t) => t.name))])
  )
  const reach = new Map(files.map((file) => [file, new Set(direct.get(file))]))
  for (let changed = true; changed;) {
    changed = false
    for (const file of files) {
      const mine = reach.get(file)!
      for (const next of edges.get(file)!) {
        for (const name of reach.get(next)!) {
          if (!mine.has(name)) {
            mine.add(name)
            changed = true
          }
        }
      }
    }
  }
  const perType = types.map((t) => {
    const list = files.filter((file) => direct.get(file)!.has(t.name))
    const reached = files.filter((file) => reach.get(file)!.has(t.name))
    return {
      name: t.name,
      module: t.module,
      files: list.length,
      reachFiles: reached.length,
      list: list.map((f) => rel(f, exDir)),
      why: Object.fromEntries(list.map((f) => [rel(f, exDir), uses(f, t)]))
    }
  })
  const lines = locOf(worktree, rel(exDir), 1)
  return {
    status: "ok",
    dir: rel(exDir),
    method: "Per type, the example source files that use it directly: an import from a types entry (" +
      (config.examples?.importSpecifiers ?? []).join(" | ") +
      ") that binds the type's module by name" + (moduleFile ? `, or an import of ${moduleFile}` : "") +
      (useMermaid
        ? ", or a string/template literal of 2+ lines whose first Mermaid line (past front matter and %% lines) matches the type's keyword regex (src/mermaid/Keywords.ts)"
        : "") +
      (patterns.length ? `, or a source match of ${patterns.join(" | ")}` : "") +
      ". reachFiles adds files that import (relatively, within the folder, transitively) a file that uses it. Parsed with TypeScript 5.9 (the workspace's typescript-5.9).",
    files: files.length,
    lines: pickCounts(lines.total),
    typesUsed: perType.filter((t) => t.files > 0).length,
    typesReached: perType.filter((t) => t.reachFiles > 0).length,
    perType
  }
}

/** Every public name per entry, with the TypeScript checker (the workspace's TypeScript 5.9). */
const measureExports = async () => {
  const ts = await typescript()
  const skip = new Set(config.exports?.skip ?? [])
  const conditions = new Set([...sourceConditions, "types", "import", "default"])
  const entries = Object.keys(
    typeof pkg.exports === "object" && pkg.exports !== null && Object.keys(pkg.exports).some((k) => k.startsWith("."))
      ? pkg.exports
      : { ".": pkg.exports }
  )
    .filter((subpath) => !skip.has(subpath) && !subpath.includes("*"))
    .map((subpath) => {
      const target = exportTarget(pkg.exports, subpath, conditions)
      return { subpath, file: target === undefined ? undefined : path.join(packageDir, target) }
    })
  const tsEntries = entries.filter((e) => e.file !== undefined && /\.(m|c)?tsx?$/.test(e.file) && fs.existsSync(e.file))
  const program = ts.createProgram(tsEntries.map((e) => e.file), {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    customConditions: [...sourceConditions],
    noEmit: true,
    skipLibCheck: true,
    strict: true,
    types: [],
    lib: ["lib.esnext.d.ts", "lib.dom.d.ts"]
  })
  const checker = program.getTypeChecker()
  const F = ts.SymbolFlags
  const isTypeOnlyAlias = (s: any): boolean =>
    (s.declarations ?? []).some((d: any) =>
      ts.isTypeOnlyExportDeclaration?.(d) ?? ts.isTypeOnlyImportOrExportDeclaration?.(d) ?? false
    )
  const classify = (s: any) => {
    const target = s.flags & F.Alias ? checker.getAliasedSymbol(s) : s
    const isModule = Boolean(target.flags & F.ValueModule) &&
      (target.declarations ?? []).some((d: any) => ts.isSourceFile(d) || ts.isModuleDeclaration(d))
    const typeOnly = isTypeOnlyAlias(s)
    const value = !typeOnly && Boolean(target.flags & F.Value)
    const type = Boolean(target.flags & F.Type) || (isModule && !value) ||
      (typeOnly && !(target.flags & F.Type) && !isModule)
    return { target, isModule, value, type: type || isModule }
  }
  const tally = (symbols: ReadonlyArray<any>) => {
    let values = 0
    let types = 0
    let both = 0
    let namespaces = 0
    for (const s of symbols) {
      const c = classify(s)
      if (c.isModule) namespaces++
      if (c.value && c.type) both++
      else if (c.value) values++
      else if (c.type) types++
    }
    return {
      names: symbols.length,
      valueOnly: values,
      typeOnly: types,
      both,
      values: values + both,
      types: types + both,
      namespaces
    }
  }
  const perEntry = entries.map((e) => {
    if (e.file === undefined || !tsEntries.includes(e)) {
      return {
        subpath: e.subpath,
        file: e.file ? rel(e.file, packageDir) : null,
        status: "skipped",
        reason: e.file ? "not a TypeScript entry" : "no file under the source/types/default conditions"
      }
    }
    const sf = program.getSourceFile(e.file)
    const msym = sf ? checker.getSymbolAtLocation(sf) : undefined
    const top = msym ? checker.getExportsOfModule(msym) : []
    const flat: Array<any> = []
    const namespaces: Record<string, number> = {}
    for (const s of top) {
      const c = classify(s)
      if (c.isModule) {
        const members = checker.getExportsOfModule(c.target)
        namespaces[ts.symbolName(s)] = members.length
        flat.push(...members)
      } else flat.push(s)
    }
    return {
      subpath: e.subpath,
      file: rel(e.file, packageDir),
      status: "ok",
      top: tally(top),
      flat: tally(flat),
      namespaces
    }
  })
  const ok = perEntry.filter((e: any) => e.status === "ok") as Array<any>
  const sumOf = (key: "top" | "flat", field: string) => ok.reduce((s, e) => s + e[key][field], 0)
  return {
    status: "ok",
    method:
      "TypeScript 5.9 checker (the workspace's typescript-5.9) over each entry's source file (exports under the source condition): `top` is getExportsOfModule; `flat` replaces each namespace re-export (export * as X) by its members, one level. A name is a value (Value flags, not exported type-only), a type (Type flags, or a namespace), or both.",
    typescript: ts.version,
    entries: perEntry,
    totals: {
      entries: ok.length,
      top: sumOf("top", "names"),
      flat: sumOf("flat", "names"),
      flatValues: sumOf("flat", "values"),
      flatTypes: sumOf("flat", "types")
    }
  }
}

/** One build, by bench/lib/bytes.ts: minified for a browser, the external modules outside, gzipped (level 6) per chunk loaded at first. */
const built = async (file: string, first: boolean, target: "browser" | "bun" = "browser") => {
  const { minified, gzipped, chunks, modules } = await build(file, {
    first,
    target,
    external: config.bytes?.external ?? OUTSIDE,
    conditions: sourceConditions
  })
  return { minified, gzipped, chunks, modules }
}

const measureBytes = async () => {
  const conditions = new Set([...sourceConditions, "import", "default"])
  const budgetsFile = config.bytes?.budgets !== undefined ? path.join(packageDir, config.bytes.budgets) : undefined
  const budgets: Record<string, { budget: number; fixture?: string; file?: string }> =
    budgetsFile !== undefined && fs.existsSync(budgetsFile) ? readJson(budgetsFile).bytes?.entries ?? {} : {}
  const outside = config.bytes?.outside ?? {}
  const exportsMap =
    typeof pkg.exports === "object" && pkg.exports !== null && Object.keys(pkg.exports).some((k) => k.startsWith("."))
      ? pkg.exports
      : { ".": pkg.exports }
  const rows: Array<{ name: string; entry: string; file: string; first: boolean; kind: "entry" | "fixture" }> = []
  const fixtureNames = new Set((config.bytes?.fixtures ?? []).map((row) => row.name))
  for (const subpath of Object.keys(exportsMap)) {
    if (subpath.includes("*")) continue
    const target = exportTarget(pkg.exports, subpath, conditions)
    // An entry a fixture row measures under its own name is also built whole, named apart.
    const name = fixtureNames.has(subpath) ? `${subpath} (whole entry)` : subpath
    if (target !== undefined) {
      rows.push({ name, entry: subpath, file: path.join(packageDir, target), first: false, kind: "entry" })
    }
  }
  for (const row of config.bytes?.fixtures ?? []) {
    rows.push({
      name: row.name,
      entry: row.entry ?? row.name,
      file: path.join(packageDir, row.file),
      first: row.first === true,
      kind: "fixture"
    })
  }
  const cwd = process.cwd()
  process.chdir(packageDir)
  try {
    const results = await Promise.all(rows.map(async (row) => {
      const isOutside = Object.hasOwn(outside, row.entry) && row.kind === "entry"
      const base = {
        name: row.name,
        entry: row.entry,
        kind: row.kind,
        file: rel(row.file, packageDir),
        first: row.first,
        outside: isOutside ? outside[row.entry] : null
      }
      // A budgets.json row with a fixture measures the fixture, so the whole entry of the same name is not the budgeted number.
      const budgetRow = budgets[row.name]
      const budget = budgetRow !== undefined && (row.kind === "fixture" || budgetRow.fixture === undefined)
        ? budgetRow.budget
        : null
      try {
        return { ...base, target: "browser", budget, ...(await built(row.file, row.first)) }
      } catch (error) {
        if (!isOutside) {
          return { ...base, budget, status: "failed", error: String((error as Error).message ?? error).slice(0, 400) }
        }
        try {
          return {
            ...base,
            target: "bun",
            budget,
            note: `does not build for a browser (${
              String((error as Error).message ?? error).split("\n")[0]?.slice(0, 160)
            }); built with target bun`,
            ...(await built(row.file, row.first, "bun"))
          }
        } catch (again) {
          return { ...base, budget, status: "failed", error: String((again as Error).message ?? again).slice(0, 400) }
        }
      }
    }))
    const page = results.filter((r: any) =>
      r.outside === null && r.gzipped !== undefined && !String(r.name).endsWith("(whole entry)")
    )
    return {
      status: "ok",
      method: "bench/lib/bytes.ts (today's bench/bytes.ts replicated): Bun.build({ minify, target browser, external " +
        JSON.stringify(config.bytes?.external ?? OUTSIDE) +
        ", conditions " + JSON.stringify(sourceConditions) +
        ", splitting only for a `first` row }), chunk names rewritten from their modules (today's bench/chunks.ts), each chunk loaded at first gzipped by Bun.gzipSync at level 6 and summed. Every exports entry is built whole; fixture rows build the page file the config names. Outside rows that fail for a browser are built for bun and marked.",
      rows: results,
      indexSum: {
        gzipped: page.reduce((s, r: any) => s + r.gzipped, 0),
        rows: page.length,
        note:
          "sum of the gzipped bytes of every row a page can load (not outside, a fixture row in place of the whole entry it measures): entries share modules, so this is a size index to compare runs by, not any page's load"
      }
    }
  } finally {
    process.chdir(cwd)
  }
}

/** Static count of test calls (TypeScript AST), then the worktree's test script, run. */
const measureTests = async () => {
  const dirs = config.tests?.dirs ?? ["test"]
  const pattern = new RegExp(config.tests?.pattern ?? "\\.(test|spec)\\.(ts|tsx|js|mjs)$")
  const files = dirs.flatMap((dir) => walkFiles(path.join(worktree, dir), (file) => pattern.test(file)))
  const byCallee: Record<string, number> = {}
  let calls = 0
  for (const file of files) {
    for (const callee of (await parseFile(file)).calls) {
      byCallee[callee] = (byCallee[callee] ?? 0) + 1
      calls++
    }
  }
  const staticCount = {
    files: files.length,
    calls,
    byCallee: Object.fromEntries(Object.entries(byCallee).sort((a, b) => b[1] - a[1])),
    method:
      `TypeScript AST: every call whose callee is \`it\` or \`test\`, or a property chain on one (it.effect, it.prop, it.each, test.skip, it.layer, ...), in files matching ${pattern} under ${
        dirs.join(", ")
      }. it.each(table)(...) counts once; it.layer(...)(...) counts as one call besides the tests inside.`
  }
  const scriptName = config.tests?.script ?? "test"
  // `bun run` runs the script of the package.json in scriptsDir, so that is the script read here.
  const script: string | undefined = readJson(path.join(scriptsDir, "package.json")).scripts?.[scriptName]
  if (script === undefined) {
    return { status: "ok", static: staticCount, run: { status: "unsupported", reason: `no ${scriptName} script` } }
  }
  const isVitest = /\bvitest\b/.test(script)
  const jsonOut = path.join(tmp, "vitest.json")
  const logFile = path.join(tmp, "test.log")
  const cmd = [
    "bun",
    "run",
    scriptName,
    ...(isVitest ? ["--reporter=default", "--reporter=json", `--outputFile.json=${jsonOut}`] : [])
  ]
  const started = performance.now()
  const proc = Bun.spawn(cmd, {
    cwd: scriptsDir,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" }
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ])
  const seconds = (performance.now() - started) / 1000
  fs.writeFileSync(logFile, stdout + stderr)
  let counts: any = null
  if (isVitest && fs.existsSync(jsonOut)) {
    const j = readJson(jsonOut)
    counts = {
      files: (j.testResults ?? []).length,
      failedFiles: (j.testResults ?? []).filter((r: any) => r.status === "failed").length,
      tests: j.numTotalTests,
      passed: j.numPassedTests,
      failed: j.numFailedTests,
      skipped: j.numPendingTests,
      todo: j.numTodoTests,
      success: j.success
    }
  } else {
    const m = /Tests\s+(?:(\d+) failed\s*\|\s*)?(?:(\d+) passed)?(?:\s*\|\s*(\d+) skipped)?/.exec(stdout)
    if (m) {
      counts = {
        failed: Number(m[1] ?? 0),
        passed: Number(m[2] ?? 0),
        skipped: Number(m[3] ?? 0),
        parsedFrom: "stdout summary line"
      }
    }
  }
  const vitestDuration = /Duration\s+([^\n]+)/.exec(stdout)?.[1]?.trim() ?? null
  return {
    status: "ok",
    static: staticCount,
    run: {
      status: code === 0 ? "passed" : "failed",
      command: cmd.slice(0, 3).join(" ") + (isVitest ? " (+ JSON reporter)" : ""),
      runtime: "the script's own (vitest's bin runs under `node` from PATH: " +
        (sh(["node", "--version"]).out.trim() || "?") + ")",
      exitCode: code,
      wallSeconds: round(seconds, 2),
      vitestDuration,
      counts,
      ...(code === 0 ? {} : { tail: tail(stdout + stderr, 40) })
    }
  }
}

/**
 * A shell script's top-level `&&` stages, quotes respected. Not splittable (run whole) when it has an unquoted
 * `|`, `||`, `;`, `(`, `)` or backtick, where running the stages one by one would change what runs.
 */
const splitAnd = (script: string): { stages: Array<string>; splittable: boolean } => {
  const stages: Array<string> = []
  let quote: string | undefined
  let current = ""
  let splittable = true
  for (let i = 0; i < script.length; i++) {
    const c = script[i]!
    if (quote !== undefined) {
      if (c === "\\" && quote === "\"") {
        current += c + (script[i + 1] ?? "")
        i++
        continue
      }
      if (c === quote) quote = undefined
      current += c
      continue
    }
    if (c === "'" || c === "\"") {
      quote = c
      current += c
      continue
    }
    if (c === "&" && script[i + 1] === "&") {
      stages.push(current.trim())
      current = ""
      i++
      continue
    }
    if ("|;()`".includes(c)) splittable = false
    current += c
  }
  stages.push(current.trim())
  return { stages: stages.filter(Boolean), splittable }
}

/** The ready script's `&&` stages, each run on its own so a failing stage is reported and the rest still run. */
const measureReady = async () => {
  const scriptName = config.ready?.script ?? "ready"
  const scripts = readJson(path.join(scriptsDir, "package.json")).scripts ?? {}
  const script: string | undefined = scripts[scriptName]
  if (script === undefined) return { status: "unsupported", reason: `no ${scriptName} script` }
  const { stages: parts, splittable } = splitAnd(script)
  const stages = splittable ? parts : [script]
  const rows: Array<any> = []
  const started = performance.now()
  for (const stage of stages) {
    const t0 = performance.now()
    const proc = Bun.spawn(["sh", "-c", stage], {
      cwd: scriptsDir,
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" }
    })
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited
    ])
    const seconds = (performance.now() - t0) / 1000
    fs.writeFileSync(path.join(tmp, `ready-${rows.length + 1}.log`), stdout + stderr)
    rows.push({
      stage,
      ok: code === 0,
      exitCode: code,
      seconds: round(seconds, 2),
      ...(code === 0 ? {} : { tail: tail(stdout + stderr, 30) })
    })
    log(`    ready: ${code === 0 ? "ok  " : "FAIL"} ${seconds.toFixed(1).padStart(6)} s  ${stage}`)
  }
  return {
    status: "ok",
    script: `${scriptName}: ${script}`,
    split: splittable,
    method:
      "each `&&` stage of the script run by `sh -c` in turn, in the script folder; a failing stage is recorded and the next still runs. Total = sum of stage wall times.",
    stages: rows,
    passed: rows.every((r) => r.ok),
    totalSeconds: round(rows.reduce((s, r) => s + r.seconds, 0), 2),
    wallSeconds: round((performance.now() - started) / 1000, 2)
  }
}

// ---------------------------------------------------------------------------------------------------------------
// B. Probe measures
// ---------------------------------------------------------------------------------------------------------------

const runSpec = (runtime: "bun" | "node", from: "source" | "dist") => ({
  worktree,
  packageDir,
  runtime,
  from,
  conditions: [...sourceConditions]
})
const conditionFlags = (
  from: "source" | "dist"
): Array<string> => (from === "source" ? sourceConditions.map((c) => `--conditions=${c}`) : [])

let probeRuns = 0
const runProbeMeasure = async (
  measure: "layout" | "drag" | "typeDraw" | "elements" | "heap" | "hot" | "motion",
  extra: { readonly op?: string; readonly runtime?: "bun" | "node"; readonly alloc?: boolean } = {}
) => {
  if (probeFile === undefined) {
    return { status: "unsupported", reason: "no probe given (--probe or the config's probe)" }
  }
  const runtime = extra.runtime ?? "bun"
  const label = [measure, extra.op, runtime === "node" ? "node" : undefined, String(++probeRuns)].filter(Boolean).join(
    "-"
  )
  const specFile = path.join(tmp, `spec-${label}.json`)
  const out = path.join(tmp, `out-${label}.json`)
  fs.writeFileSync(
    specFile,
    JSON.stringify({
      measure,
      probe: probeFile,
      run: runSpec(runtime, "source"),
      fixtures: fixturesDir,
      quick,
      out,
      op: extra.op,
      alloc: extra.alloc,
      types: typesArg
    })
  )
  const started = performance.now()
  // r5's allocation runs: --expose-gc and a 1 GB young generation, so a window of ops runs with no GC.
  const alloc = extra.alloc ? ["--expose-gc", "--max-semi-space-size=1024", "--min-semi-space-size=1024"] : []
  const bin = runtime === "bun"
    ? [process.execPath]
    : ["node", ...(config.hot?.nodeFlags ?? nodeSourceFlags()), ...alloc]
  const proc = Bun.spawn([...bin, ...conditionFlags("source"), path.join(HERE, "lib/runner.ts"), specFile], {
    cwd: packageDir,
    stdout: "pipe",
    stderr: "pipe"
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ])
  fs.writeFileSync(path.join(tmp, `runner-${label}.log`), stdout + stderr)
  if (!fs.existsSync(out)) return { status: "failed", exitCode: code, tail: tail(stdout + stderr, 30) }
  const result = readJson(out)
  return {
    ...result,
    runnerSeconds: round((performance.now() - started) / 1000, 2),
    ...(code === 0 ? {} : { exitCode: code, tail: tail(stdout + stderr, 20) })
  }
}

/** The node flags the config's first runs give node from source (today's source needs type transforms). */
const nodeSourceFlags = (): ReadonlyArray<string> =>
  (config.first?.runs ?? []).find((run) => run.runtime === "node" && run.from === "source")?.flags ?? []

/** BUDGETS `time`: the layout timed on bun; full runs also read what one layout allocates (node, BUDGETS allocMB). */
const measureLayout = async () => {
  const timed: any = await runProbeMeasure("layout")
  if (quick || timed.status !== "ok") return timed
  const node: any = await runProbeMeasure("layout", { runtime: "node", alloc: true })
  return { ...timed, alloc: node.status === "ok" ? node.alloc : { status: node.status, tail: node.tail } }
}

/** r5's hot paths, each in its own process: on bun, and (full runs, unless the config says not) on node. */
const measureHot = async () => {
  if (probeFile === undefined) return { status: "unsupported", reason: "no probe given" }
  const onNode = !quick && config.hot?.node !== false
  // BUDGETS `hot`: the median of 3 process medians, bun and node interleaved (one process each on --quick).
  const processes = quick ? 1 : 3
  const rows: Array<any> = []
  for (const op of HOT_PATHS) {
    const bunRuns: Array<any> = []
    const nodeRuns: Array<any> = []
    for (let at = 0; at < processes; at++) {
      const bun = await runProbeMeasure("hot", { op })
      bunRuns.push(bun)
      if (bun.status !== "ok") break
      if (onNode) nodeRuns.push(await runProbeMeasure("hot", { op, runtime: "node", alloc: op === "draw" && at === 0 }))
    }
    const summary = (runs: Array<any>) => {
      if (runs.length === 0) return undefined
      const good = runs.filter((r) => r.status === "ok")
      if (good.length < runs.length) return { ...runs.find((r) => r.status !== "ok"), processes: runs.length }
      return {
        status: "ok",
        medianMs: round(median(good.map((r) => r.medianMs)), 4),
        processMediansMs: good.map((r) => round(r.medianMs, 4)),
        items: good[0].items,
        runs: good[0].runs,
        warm: good[0].warm,
        fresh: good[0].fresh,
        r5: good[0].r5,
        loadMs: round(median(good.map((r) => r.loadMs)), 1),
        setupMs: round(median(good.map((r) => r.setupMs)), 1),
        ...(good[0].alloc === undefined ? {} : { alloc: good[0].alloc })
      }
    }
    const node = summary(nodeRuns)
    rows.push({ op, bun: summary(bunRuns), ...(node === undefined ? {} : { node }) })
  }
  return {
    status: rows.every((r) => r.bun.status === "unsupported") ? "unsupported" : "ok",
    method:
      "research/r5-perf/prof/hot.ts's paths through the probe's `hot` capability: in each process, r5's runs after its warm calls, the upper median (r5's quantile 0.5), fresh inputs made before timing where r5 runs --fresh (check, draw, boardFirstHtml); the median of " +
      processes +
      " process medians per runtime, bun and node interleaved; the first node process of draw also reads the bytes one op allocates (heapUsed over a window with no GC, --expose-gc).",
    rows
  }
}

const flowchartMermaid = (): string => {
  const types = readJson(path.join(fixturesDir, "types.json")).types as ReadonlyArray<
    { name: string; fixture: { mermaid: string } }
  >
  return types.find((t) => t.name === "flowchart")!.fixture.mermaid
}

let built_dist: { ok: boolean; seconds: number; tail?: string } | undefined
const ensureDist = async (): Promise<{ ok: boolean; seconds: number; tail?: string } | undefined> => {
  if (built_dist !== undefined) return built_dist
  const cmd = config.first?.build
  if (cmd === undefined) return undefined
  const t0 = performance.now()
  const proc = Bun.spawn(["sh", "-c", cmd], { cwd: scriptsDir, stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ])
  built_dist = {
    ok: code === 0,
    seconds: round((performance.now() - t0) / 1000, 2),
    ...(code === 0 ? {} : { tail: tail(stdout + stderr, 20) })
  }
  return built_dist
}

/** One wall-clock spawn: from Bun.spawn to exit, as the parent sees it. */
const spawnTimed = async (cmd: ReadonlyArray<string>) => {
  const t0 = performance.now()
  const proc = Bun.spawn([...cmd], { cwd: packageDir, stdout: "ignore", stderr: "pipe" })
  const [code, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()])
  const ms = performance.now() - t0
  return { ms, code, stderr: code === 0 ? "" : stderr }
}

const measureFirst = async (what: "firstDraw" | "firstBoard") => {
  if (probeFile === undefined) return { status: "unsupported", reason: "no probe given" }
  const runs: ReadonlyArray<FirstRun> = quick
    ? (config.first?.quickRuns ?? [{ runtime: "bun", from: "source" }])
    : (config.first?.runs ?? [{ runtime: "bun", from: "source" }, { runtime: "node", from: "source" }])
  const spawns = quick ? 3 : (config.first?.spawns ?? 10)
  const mermaid = flowchartMermaid()
  const modes: Array<any> = []
  for (const mode of runs) {
    const label = `${mode.runtime}, ${mode.from}${mode.flags?.length ? ` (${mode.flags.join(" ")})` : ""}`
    if (mode.from === "dist") {
      const build = await ensureDist()
      if (build === undefined) {
        modes.push({ label, ...mode, status: "skipped", reason: "the config names no build command" })
        continue
      }
      if (!build.ok) {
        modes.push({ label, ...mode, status: "failed", reason: "the build failed", tail: build.tail })
        continue
      }
    }
    const bin = mode.runtime === "bun" ? process.execPath : "node"
    const flags = [...conditionFlags(mode.from), ...(mode.flags ?? [])]
    const out = path.join(tmp, `first-${what}-${mode.runtime}-${mode.from}.json`)
    const specFile = path.join(tmp, `first-${what}-${mode.runtime}-${mode.from}-spec.json`)
    fs.writeFileSync(
      specFile,
      JSON.stringify({ what, probe: probeFile, run: runSpec(mode.runtime, mode.from), mermaid, out })
    )
    const real = [bin, ...flags, path.join(HERE, "lib/first.ts"), specFile]
    const empty = [bin, ...flags, path.join(HERE, "lib/empty.ts")]
    // One untimed spawn of each warms the OS file cache and Bun's transpiler cache, as a second run of any script has them.
    const warm = await spawnTimed(real)
    const warmResult = fs.existsSync(out) ? readJson(out) : { ok: false, error: warm.stderr }
    if (warm.code !== 0 || warmResult.ok !== true) {
      modes.push({
        label,
        ...mode,
        status: warmResult.unsupported ? "unsupported" : "failed",
        ...(warmResult.unsupported
          ? { reason: warmResult.reason ?? "the probe has no loader" }
          : { error: String(warmResult.error ?? warm.stderr).slice(0, 1500) })
      })
      continue
    }
    await spawnTimed(empty)
    const realMs: Array<number> = []
    const emptyMs: Array<number> = []
    const inside: Array<any> = []
    let failed: string | undefined
    for (let i = 0; i < spawns; i++) {
      const e = await spawnTimed(empty)
      emptyMs.push(e.ms)
      fs.rmSync(out, { force: true })
      const r = await spawnTimed(real)
      const got = fs.existsSync(out) ? readJson(out) : { ok: false, error: r.stderr }
      if (r.code !== 0 || got.ok !== true) {
        failed = String(got.error ?? r.stderr).slice(0, 1500)
        break
      }
      realMs.push(r.ms)
      inside.push(got)
    }
    if (failed !== undefined) {
      modes.push({ label, ...mode, status: "failed", error: failed })
      continue
    }
    modes.push({
      label,
      ...mode,
      status: "ok",
      spawns,
      netMs: round(median(realMs) - median(emptyMs), 2),
      wallMs: { median: round(median(realMs), 2), ...spread(realMs.map((v) => round(v, 2))) },
      emptyMs: { median: round(median(emptyMs), 2), ...spread(emptyMs.map((v) => round(v, 2))) },
      inProcessMs: {
        sinceOrigin: round(median(inside.map((x) => x.sinceOriginMs)), 2),
        probeImport: round(median(inside.map((x) => x.probeMs)), 2),
        libraryImport: round(median(inside.map((x) => x.importMs)), 2),
        operation: round(median(inside.map((x) => x.opMs)), 2)
      },
      outputBytes: inside[0]?.bytes ?? null
    })
  }
  return {
    status: modes.every((m) => m.status === "unsupported") ? "unsupported" : "ok",
    method: `wall time of a fresh process (${
      what === "firstDraw"
        ? "start to the flowchart fixture's first SVG string"
        : "start to the first server-rendered HTML of an interactive Effect UI board of the flowchart fixture"
    }), median of ${spawns} spawns after one untimed warm spawn, minus the median of as many empty spawns (the same runtime and flags on an empty script), interleaved empty/real. Spawned by Bun.spawn from measure.ts, cwd the package; in-process times are performance.now() at each point (ms since the process's time origin).`,
    fixture: "fixtures/types.json flowchart (flowchart-docs.json#6)",
    build: built_dist ?? null,
    modes
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------------------------------------------

const MEASURES: Record<MeasureName, () => Promise<any>> = {
  loc: measureLoc,
  examples: measureExamples,
  exports: measureExports,
  bytes: measureBytes,
  layout: () => measureLayout(),
  drag: () => runProbeMeasure("drag"),
  typeDraw: () => runProbeMeasure("typeDraw"),
  elements: () => runProbeMeasure("elements"),
  heap: () => runProbeMeasure("heap"),
  firstDraw: () => measureFirst("firstDraw"),
  firstBoard: () => measureFirst("firstBoard"),
  hot: measureHot,
  motion: () => runProbeMeasure("motion"),
  tests: measureTests,
  ready: measureReady
}

const startedAt = new Date()
const fixtures = verifyFixtures()
if (!fixtures.ok && selected.some((m) => GROUPS.probe!.includes(m) || m === "examples")) {
  console.error(
    `fixtures changed since make-fixtures.ts wrote them: ${
      fixtures.files.filter((f) => !f.matches).map((f) => f.name).join(", ")
    }`
  )
  process.exit(2)
}
const toolFiles = [
  "measure.ts",
  "probe.ts",
  "lib/context.ts",
  "lib/runner.ts",
  "lib/first.ts",
  "lib/empty.ts",
  "lib/headline.ts",
  "lib/loc.ts",
  "lib/bytes.ts"
]
const result: Record<string, any> = {
  schema: "effect-diagram-bench/1",
  tool: {
    version: TOOL_VERSION,
    files: Object.fromEntries(toolFiles.map((f) => [f, sha256(fs.readFileSync(path.join(HERE, f))).slice(0, 16)])),
    probe: probeFile === undefined
      ? null
      : { file: probeFile, sha256: sha256(fs.readFileSync(probeFile)).slice(0, 16) },
    config: configFile ?? null
  },
  args: {
    worktree,
    probe: probeFile ?? null,
    out: outFile,
    only: onlyArg ?? null,
    quick,
    types: typesArg ?? null,
    tmp
  },
  startedAt: startedAt.toISOString(),
  machine: { ...machine(), loadAverageStart: os.loadavg().map((v) => round(v, 2)) },
  worktree: {
    path: worktree,
    packageDir: rel(packageDir) || ".",
    name: pkg.name ?? null,
    version: pkg.version ?? null,
    ...gitState()
  },
  fixtures,
  config,
  measures: {} as Record<string, any>
}
log(
  `measure.ts on ${worktree} (${result.worktree.sha?.slice(0, 8) ?? "no git"}${
    result.worktree.dirty ? ", dirty" : ""
  }), ${quick ? "quick" : "full"}: ${selected.join(", ")}`
)
for (const name of selected) {
  const t0 = performance.now()
  log(`  ${name} ...`)
  try {
    result.measures[name] = await MEASURES[name]()
  } catch (error) {
    result.measures[name] = { status: "failed", error: String((error as Error)?.stack ?? error).slice(0, 3000) }
  }
  result.measures[name].measureSeconds = round((performance.now() - t0) / 1000, 2)
  log(`  ${name}: ${result.measures[name].status} in ${result.measures[name].measureSeconds} s`)
}
result.finishedAt = new Date().toISOString()
result.wallSeconds = round((Date.now() - startedAt.getTime()) / 1000, 1)
result.machine.loadAverageEnd = os.loadavg().map((v) => round(v, 2))
result.worktree.after = gitState()
result.worktree.changedByRun = result.worktree.after.dirty !== result.worktree.dirty ||
  JSON.stringify(result.worktree.after.changed) !== JSON.stringify(result.worktree.changed)
fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, `${JSON.stringify(result, null, 1)}\n`)
if (!has("--keep-tmp")) fs.rmSync(tmp, { recursive: true, force: true })
for (const h of headline(result)) log(`  ${h.label.padEnd(52)} ${formatHeadline(h, h.value)}`)
const notOk = Object.entries(result.measures).filter(([, v]: [string, any]) => v.status !== "ok")
if (notOk.length > 0) log(`  not ok: ${notOk.map(([k, v]: [string, any]) => `${k} (${v.status})`).join(", ")}`)
log(`wrote ${outFile} in ${result.wallSeconds} s${has("--keep-tmp") ? `; logs in ${tmp}` : ""}`)
