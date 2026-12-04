/**
 * `bun run ready`: every gate, each stage timed. A lane merges into `rewrite` only when this passes.
 *
 *   bun bench/ready.ts [--only types,lint,...] [--bail] [--step <id>]
 *
 * Stages, in order:
 *   types   the Effect-patched tsc on every project, then `effect-tsgo diagnostics --strict` (Effect warnings fail)
 *   lint    oxlint (warnings fail) and `dprint check`
 *   tests   vitest (under Node, DECISIONS 10's lead default): the package's tests, the bench's and the docs'
 *   laws    vitest: the laws every type passes
 *   gone    vitest: today's removed paths stay removed
 *   lines   bench/gates/lines.ts       bytes  bench/gates/bytes.ts       pure  bench/gates/pure.ts
 *   api     bench/gates/api.ts         packed bench/gates/packed.ts (check-packed)
 */
import * as fs from "node:fs"
import * as path from "node:path"
import { plain, ROOT } from "./lib/workspace.ts"

const STAGES = ["types", "lint", "tests", "laws", "gone", "lines", "bytes", "pure", "api", "packed"] as const
type Stage = (typeof STAGES)[number]
const argv = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const at = argv.indexOf(name)
  return at >= 0 ? argv[at + 1] : undefined
}
const only = flag("--only")?.split(",").map((s) => s.trim())
for (const name of only ?? []) {
  if (!(STAGES as ReadonlyArray<string>).includes(name)) {
    throw new Error(`unknown stage ${name}: one of ${STAGES.join(", ")}`)
  }
}
const bail = argv.includes("--bail")
const step = flag("--step")
const bin = (name: string): string => path.join(ROOT, "node_modules/.bin", name)
const bun = process.execPath

interface Ran {
  readonly ok: boolean
  readonly seconds: number
  readonly text: string
}
const run = (cmd: ReadonlyArray<string>, env: Record<string, string> = {}): Ran => {
  const started = performance.now()
  const out = Bun.spawnSync([...cmd], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", ...env }
  })
  return {
    ok: out.exitCode === 0,
    seconds: (performance.now() - started) / 1000,
    text: plain(`${out.stdout.toString()}${out.stderr.toString()}`).trim()
  }
}

/**
 * Every TypeScript project: each package, its tests, the bench, the root, and each app (apps/docs). A project with
 * no inputs yet is skipped.
 */
const projects = (): ReadonlyArray<string> => {
  const found = ["tsconfig.json", "bench/tsconfig.json"]
  for (const pkg of fs.readdirSync(path.join(ROOT, "packages")).sort()) {
    for (const rel of ["tsconfig.json", "test/tsconfig.json", "bin/tsconfig.json"]) {
      if (fs.existsSync(path.join(ROOT, "packages", pkg, rel))) found.push(`packages/${pkg}/${rel}`)
    }
  }
  const apps = path.join(ROOT, "apps")
  for (const app of fs.existsSync(apps) ? fs.readdirSync(apps).sort() : []) {
    if (fs.existsSync(path.join(apps, app, "tsconfig.json"))) found.push(`apps/${app}/tsconfig.json`)
  }
  return found
}
const hasTests = (dir: string, keep: (file: string) => boolean = () => true): boolean => {
  const full = path.join(ROOT, dir)
  if (!fs.existsSync(full)) return false
  return fs.readdirSync(full, { recursive: true, encoding: "utf8" }).some((file) =>
    file.endsWith(".test.ts") && keep(file)
  )
}
const vitest = (projectNames: ReadonlyArray<string>, allowEmpty: boolean): Ran =>
  run([
    bin("vitest"),
    "run",
    ...projectNames.flatMap((name) => ["--project", name]),
    ...(allowEmpty ? ["--passWithNoTests"] : [])
  ])

const STEPS: Record<Stage, () => ReadonlyArray<{ readonly name: string; readonly ran: Ran }>> = {
  types: () => {
    const out: Array<{ name: string; ran: Ran }> = []
    for (const project of projects()) {
      const ran = run([bun, "--bun", bin("tsc"), "-p", project])
      if (!ran.ok && ran.text.includes("TS18003")) {
        out.push({ name: `tsc ${project} (no inputs yet, skipped)`, ran: { ...ran, ok: true, text: "" } })
        continue
      }
      out.push({ name: `tsc ${project}`, ran })
      out.push({
        name: `effect-tsgo diagnostics ${project}`,
        ran: run([
          bun,
          "--bun",
          bin("effect-tsgo"),
          "diagnostics",
          "--project",
          path.join(ROOT, project),
          "--format",
          "text",
          "--strict"
        ])
      })
    }
    return out
  },
  lint: () => [
    { name: "oxlint", ran: run([bun, "--bun", bin("oxlint"), "--deny-warnings"]) },
    { name: "dprint check", ran: run([bun, "--bun", bin("dprint"), "check"]) }
  ],
  tests: () => [{
    name: "vitest effect-diagram, bench, docs",
    ran: vitest(
      ["effect-diagram", "bench", "docs"],
      !hasTests("packages/effect-diagram/test", (f) => !f.startsWith("laws/"))
    )
  }],
  laws: () => [{ name: "vitest laws", ran: vitest(["laws"], !hasTests("packages/effect-diagram/test/laws")) }],
  gone: () => [{ name: "vitest gone", ran: vitest(["gone"], false) }],
  lines: () => [{
    name: "bench/gates/lines.ts",
    ran: run([bun, "bench/gates/lines.ts", ...(step === undefined ? [] : ["--step", step])])
  }],
  bytes: () => [{ name: "bench/gates/bytes.ts", ran: run([bun, "bench/gates/bytes.ts"]) }],
  pure: () => [{ name: "bench/gates/pure.ts", ran: run([bun, "bench/gates/pure.ts"]) }],
  api: () => [{ name: "bench/gates/api.ts", ran: run([bun, "bench/gates/api.ts"]) }],
  packed: () => [{ name: "bench/gates/packed.ts", ran: run([bun, "bench/gates/packed.ts"]) }]
}

const started = performance.now()
const summary: Array<{ stage: Stage; ok: boolean; seconds: number }> = []
for (const stage of STAGES) {
  if (only !== undefined && !only.includes(stage)) continue
  const t0 = performance.now()
  const parts = STEPS[stage]()
  const ok = parts.every((part) => part.ran.ok)
  const seconds = (performance.now() - t0) / 1000
  summary.push({ stage, ok, seconds })
  console.log(`${ok ? "ok  " : "FAIL"} ${stage.padEnd(7)} ${seconds.toFixed(2).padStart(6)} s`)
  for (const part of parts) {
    const last = part.ran.text.split("\n").filter((line) => line.trim() !== "").pop() ?? ""
    console.log(
      `       ${part.ran.ok ? "ok  " : "FAIL"} ${part.ran.seconds.toFixed(2).padStart(6)} s  ${part.name}${
        part.ran.ok && last !== "" ? `: ${last.slice(0, 140)}` : ""
      }`
    )
    if (!part.ran.ok) console.log(part.ran.text.split("\n").slice(-40).map((line) => `         | ${line}`).join("\n"))
  }
  if (!ok && bail) break
}
const total = (performance.now() - started) / 1000
const failed = summary.filter((s) => !s.ok)
console.log(
  `ready: ${failed.length === 0 ? "ok" : `FAIL (${failed.map((s) => s.stage).join(", ")})`} in ${total.toFixed(1)} s (${
    summary.map((s) => `${s.stage} ${s.seconds.toFixed(1)}`).join(", ")
  })`
)
process.exit(failed.length === 0 ? 0 : 1)
