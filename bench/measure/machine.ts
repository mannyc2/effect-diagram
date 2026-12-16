/** Where a run ran: the machine, the worktree's git state, and the fixtures checked against their manifest. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as os from "node:os"
import { hexOf, sh } from "./common.ts"

/** A sysctl value, or none when sysctl has no such key. */
const sysctl = Effect.fn("bench/measure/sysctl")(function*(key: string, cwd: string) {
  const run = yield* sh(["sysctl", "-n", key], cwd)
  return run.code === 0 ? String.trim(run.stdout) : undefined
})

/** A sysctl count, NaN when sysctl has none. */
const sysctlCount = (key: string, cwd: string) => Effect.map(sysctl(key, cwd), (value) => Number(value ?? NaN))

/** macOS's name, version and build, as sw_vers gives them. */
const macos = Effect.fn("bench/measure/macos")(function*(cwd: string) {
  const swVers = (flag: string) => Effect.map(sh(["sw_vers", flag], cwd), (run) => String.trim(run.stdout))
  return `${yield* swVers("-productName")} ${yield* swVers("-productVersion")} (${yield* swVers("-buildVersion")})`
})

/** The power source and battery, as pmset gives them (macOS). */
const power = (batt: string) => {
  const source = /Now drawing from '([^']+)'/.exec(batt)?.[1]
  return {
    source: source ?? null,
    onBattery: source === "Battery Power",
    battery: String.trim(/\t(\d+%;[^\n]*)/.exec(batt)?.[1] ?? "")
  }
}

/** The machine: its CPU and cores, memory, OS, runtimes and power. Commands run in `cwd`, the worktree. */
export const machine = Effect.fn("bench/measure/machine")(function*(cwd: string) {
  const darwin = process.platform === "darwin"
  const batt = darwin ? (yield* sh(["pmset", "-g", "batt"], cwd)).stdout : ""
  const node = yield* sh(["node", "--version"], cwd)
  const cpu = (darwin ? yield* sysctl("machdep.cpu.brand_string", cwd) : undefined) ?? os.cpus()[0]?.model
  const performanceCores = darwin ? yield* sysctlCount("hw.perflevel0.physicalcpu", cwd) : null
  const efficiencyCores = darwin ? yield* sysctlCount("hw.perflevel1.physicalcpu", cwd) : null
  const system = darwin ? yield* macos(cwd) : `${os.type()} ${os.release()}`
  return {
    hostname: os.hostname(),
    cpu,
    cores: { logical: os.cpus().length, performance: performanceCores, efficiency: efficiencyCores },
    memoryBytes: os.totalmem(),
    os: system,
    arch: process.arch,
    bun: `${Bun.version} (${String.slice(Bun.revision, 0, 9)})`,
    node: node.code === 0 ? String.trim(node.stdout) : null,
    paths: { bun: process.execPath, node: Bun.which("node") },
    power: darwin ? power(batt) : null
  }
})

/** A command's stdout lines, none empty. */
const lines = (text: string): Array<string> => Array.filter(String.split(text, "\n"), String.isNonEmpty)

/** The worktree's commit, branch, tracked changes (the first 50) and untracked count; nulls outside git. */
export const gitState = Effect.fn("bench/measure/gitState")(function*(worktree: string) {
  const git = (...args: Array.NonEmptyReadonlyArray<string>) => sh(["git", "-C", worktree, ...args], worktree)
  const head = yield* git("rev-parse", "HEAD")
  if (head.code !== 0) return { sha: null, dirty: null, changed: Array.empty<string>(), untracked: 0 }
  const tracked = lines((yield* git("status", "--porcelain", "--untracked-files=no")).stdout)
  const untracked = Array.filter(
    String.split((yield* git("status", "--porcelain", "--untracked-files=all")).stdout, "\n"),
    String.startsWith("??")
  )
  const branch = String.trim((yield* git("rev-parse", "--abbrev-ref", "HEAD")).stdout)
  return {
    sha: String.trim(head.stdout),
    branch,
    dirty: tracked.length > 0,
    changed: Array.take(tracked, 50),
    untracked: untracked.length
  }
})

/** fixtures/manifest.json: where the fixtures came from, and each file's SHA-256. */
const Manifest = Schema.fromJsonString(Schema.Struct({
  repo: Schema.String,
  sha: Schema.String,
  files: Schema.Record(Schema.String, Schema.Struct({ sha256: Schema.String }))
}))
const decodeManifest = Schema.decodeEffect(Manifest)

/** Each fixture's SHA-256 and size against the manifest's, and whether all match. */
export const verifyFixtures = Effect.fn("bench/measure/verifyFixtures")(function*(fixturesDir: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const manifest = yield* decodeManifest(
    yield* fs.readFileString(path.join(fixturesDir, "manifest.json"))
  )
  const files = yield* Effect.forEach(Record.toEntries(manifest.files), ([name, want]) =>
    Effect.gen(function*() {
      const bytes = yield* fs.readFile(path.join(fixturesDir, name))
      const sha256 = yield* hexOf(bytes)
      return { name, sha256, bytes: bytes.length, matches: sha256 === want.sha256 }
    }), { concurrency: 1 })
  return { from: `${manifest.repo} ${manifest.sha}`, files, ok: Array.every(files, (f) => f.matches) }
})
