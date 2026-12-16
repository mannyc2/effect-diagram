/**
 * The feature examples' own facts, read from this repository into examples/data, each file with the commit it read
 * (catalog §D: own data is written by a script, never by hand).
 *
 *   bun --conditions=@effect-diagram/source apps/docs/scripts/features.ts
 *
 * Agent sessions are recorded here too: each example's scripted session run once, its answers written down, so the
 * test that replays it compares against what was recorded.
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { identity } from "effect/Function"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { build, OUTSIDE } from "../../../bench/lib/bytes.ts"
import { entries, SOURCE } from "../../../bench/lib/workspace.ts"
import * as Library from "./library.ts"
import * as Repo from "./repo.ts"

// The rewrite's lanes: each lane branch, its head, and whether rewrite has merged it.
const lanes = Effect.gen(function*() {
  const merged = new Set(
    String.split(
      yield* Repo.git("branch", "--merged", "rewrite", "--list", "lane/*", "--format=%(refname:short)"),
      "\n"
    )
  )
  const refs = yield* Repo.git("for-each-ref", "--format=%(refname:short) %(objectname:short=8)", "refs/heads/lane/")
  return {
    command: "git for-each-ref refs/heads/lane/; git branch --merged rewrite --list 'lane/*'",
    lanes: Array.map(String.split(refs, "\n"), (line) => {
      const [branch, head = ""] = String.split(line, " ")
      return { lane: String.replace(branch, /^lane\//, ""), head, merged: merged.has(branch) }
    })
  }
})

/** The name of the tests stage of bench/ready.ts at a commit. */
const testsAt = Effect.fnUntraced(function*(commit: string) {
  const name = /tests: \(\) => \[\{\s*name: "([^"]+)"/.exec(yield* Repo.git("show", `${commit}:bench/ready.ts`))?.[1]
  if (name === undefined) {
    return yield* new Repo.Unexpected({ message: `bench/ready.ts at ${commit} has no tests stage` })
  }
  return { commit, tests: name }
})

// The ready gate's stages, and what its tests stage ran before and after the docs project joined it.
const readyHistory = Effect.gen(function*() {
  const stages = /const STAGES = \[([^\]]+)\]/.exec(yield* Repo.git("show", "rewrite:bench/ready.ts"))?.[1]
  if (stages === undefined) return yield* new Repo.Unexpected({ message: "bench/ready.ts has no STAGES" })
  return {
    command: "git show <commit>:bench/ready.ts: STAGES on rewrite, and the tests stage's name at each commit",
    stages: Array.map(String.split(stages, ","), (x) => String.replace(String.trim(x), /"/g, "")),
    before: yield* testsAt("84487fe0"),
    after: yield* testsAt("2a3150dc")
  }
})

/** What bench/configs/rewrite.json says of bytes: the entries no page loads. */
const Config = Schema.Struct({ bytes: Schema.Struct({ outside: Schema.Record(Schema.String, Schema.String) }) })

// Each public module's entry and each type's, of effect-diagram (the paths a page imports), gzipped: built alone by
// bench/lib/bytes.ts (minified for a browser, Effect outside, gzip level 6), but the entries no page loads
// (bench/configs/rewrite.json's bytes.outside).
const bytesPerImport = Effect.gen(function*() {
  const { outside } = (yield* Repo.readJson("bench/configs/rewrite.json", Config)).bytes
  const listed = Array.filter(yield* entries(), (entry) => entry.pkg.name === Library.UMBRELLA)
  const weighed = Array.filter(
    listed,
    (entry) => !Record.has(outside, entry.subpath) && /^\.\/([A-Z]\w*|types\/\w+)$/.test(entry.subpath)
  )
  const rows = yield* Effect.forEach(
    weighed,
    (entry) =>
      Effect.map(
        build(entry.file, { external: OUTSIDE, conditions: [SOURCE] }),
        ({ gzipped }) => ({ entry: entry.subpath, gzipped })
      ),
    { concurrency: 1 }
  )
  return {
    command:
      "bench/lib/bytes.ts build of each module's and each type's entry (bench/configs/rewrite.json bytes.outside left out)",
    rows
  }
})

// Commits per day: every commit on every branch of this repository, by the day of its author date.
const commitsPerDay = Effect.gen(function*() {
  const days = Array.groupBy(
    String.split(yield* Repo.git("log", "--all", "--format=%ad", "--date=short"), "\n"),
    identity
  )
  return {
    command: "git log --all --format=%ad --date=short, counted per day",
    days: Array.map(
      Array.sortWith(Record.toEntries(days), ([day]) => day, (a, b) => String.localeCompare(a, b)),
      ([day, commits]) => ({ day, commits: commits.length })
    )
  }
})

/** The catalog's rows, as far as its coverage reads them. */
const Catalog = Schema.Array(Schema.Struct({
  id: Schema.String,
  group: Schema.String,
  types: Schema.Array(Schema.String)
}))

// The catalog's coverage: for each feature group (catalog §B) and each of the 33 types, how many rows draw it.
const catalogCoverage = Effect.gen(function*() {
  const { keys, names } = yield* Effect.promise(() => import("../src/types.ts"))
  const catalog = yield* Repo.readJson("apps/docs/src/catalog.json", Catalog)
  // The type groups (catalog §A) are named by their types; the rest are the feature groups.
  const typeGroups = new Set(Record.values(names))
  const groups = Array.filter(Array.dedupe(Array.map(catalog, (r) => r.group)), (g) => !typeGroups.has(g))
  return {
    command: "apps/docs/src/catalog.json: the feature groups' rows, counted by group and by each type a row names",
    groups: Array.map(groups, (group) => ({
      group,
      rows: Array.filter(catalog, (r) => r.group === group).length,
      types: Record.fromEntries(
        Array.map(
          keys,
          (k) => [k, Array.filter(catalog, (r) => r.group === group && Array.contains(r.types, k)).length]
        )
      )
    }))
  }
})

// The agent sessions: what each answered when recorded.
const agentFix = Effect.gen(function*() {
  const { session } = yield* Effect.promise(() => import("../examples/code/mcp-agent-fix.ts"))
  return { command: "the session in apps/docs/examples/code/mcp-agent-fix.ts, run once", turns: yield* session }
})
const lookPng = Effect.gen(function*() {
  const { session } = yield* Effect.promise(() => import("../examples/code/mcp-look-png.ts"))
  return { command: "the session in apps/docs/examples/code/mcp-look-png.ts, run once", turns: yield* session }
})
const clientConfig = Effect.gen(function*() {
  const { exchange } = yield* Effect.promise(() => import("../examples/code/mcp-client-config.ts"))
  return {
    command: "effect-diagram mcp, sent initialize and tools/list (apps/docs/examples/code/mcp-client-config.ts)",
    turns: yield* exchange
  }
})

const program = Effect.gen(function*() {
  const at = yield* Repo.commit
  yield* Repo.write(at, "rewrite-lanes.json", yield* lanes)
  yield* Repo.write(at, "ready-history.json", yield* readyHistory)
  yield* Repo.write(at, "bytes-per-import.json", yield* bytesPerImport)
  yield* Repo.write(at, "commits-per-day.json", yield* commitsPerDay)
  yield* Repo.write(at, "catalog-coverage.json", yield* catalogCoverage)
  yield* Repo.write(at, "mcp-agent-fix.session.json", yield* agentFix)
  yield* Repo.write(at, "mcp-look-png.session.json", yield* lookPng)
  yield* Repo.write(at, "mcp-client-config.session.json", yield* clientConfig)
})

program.pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
