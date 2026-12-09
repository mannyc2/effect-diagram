/**
 * The feature examples' own facts, read from this repository into examples/data, each file with the commit it read
 * (catalog §D: own data is written by a script, never by hand).
 *
 *   bun --conditions=@effect-diagram/source apps/docs/scripts/features.ts
 *
 * Agent sessions are recorded here too: each example's scripted session run once, its answers written down, so the
 * test that replays it compares against what was recorded.
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Effect from "effect/Effect"
import { execSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { build, OUTSIDE } from "../../../bench/lib/bytes.ts"
import { entries, SOURCE } from "../../../bench/lib/workspace.ts"

const repo = join(import.meta.dirname, "../../..")
const out = join(import.meta.dirname, "../examples/data")
const sh = (cmd: string): string => execSync(cmd, { cwd: repo, encoding: "utf8" }).trim()
const at = sh("git rev-parse --short=8 HEAD")
const write = (file: string, value: object): void => {
  writeFileSync(join(out, file), `${JSON.stringify({ at, ...value }, null, 2)}\n`)
  console.log(`examples/data/${file}`)
}

// The rewrite's lanes: each lane branch, its head, and whether rewrite has merged it.
{
  const merged = new Set(sh("git branch --merged rewrite --list 'lane/*' --format='%(refname:short)'").split("\n"))
  const lanes = sh("git for-each-ref --format='%(refname:short) %(objectname:short=8)' refs/heads/lane/")
    .split("\n")
    .map((line) => {
      const [branch = "", head = ""] = line.split(" ")
      return { lane: branch.replace(/^lane\//, ""), head, merged: merged.has(branch) }
    })
  write("rewrite-lanes.json", {
    command: "git for-each-ref refs/heads/lane/; git branch --merged rewrite --list 'lane/*'",
    lanes
  })
}

// The ready gate's stages, and what its tests stage ran before and after the docs project joined it.
{
  const stages = /const STAGES = \[([^\]]+)\]/.exec(sh("git show rewrite:bench/ready.ts"))?.[1]
  const tests = (commit: string) => {
    const name = /tests: \(\) => \[\{\s*name: "([^"]+)"/.exec(sh(`git show ${commit}:bench/ready.ts`))?.[1]
    if (name === undefined) throw new Error(`bench/ready.ts at ${commit} has no tests stage`)
    return { commit, tests: name }
  }
  if (stages === undefined) throw new Error("bench/ready.ts has no STAGES")
  write("ready-history.json", {
    command: "git show <commit>:bench/ready.ts: STAGES on rewrite, and the tests stage's name at each commit",
    stages: stages.split(",").map((x) => x.trim().replace(/"/g, "")),
    before: tests("84487fe0"),
    after: tests("2a3150dc")
  })
}

// Each public module's entry and each type's, gzipped: built alone by bench/lib/bytes.ts (minified for a browser,
// Effect outside, gzip level 6), but the entries no page loads (bench/configs/rewrite.json's bytes.outside).
{
  const outside = (JSON.parse(readFileSync(join(repo, "bench/configs/rewrite.json"), "utf8")) as {
    readonly bytes: { readonly outside: Readonly<Record<string, string>> }
  }).bytes.outside
  const rows: Array<{ readonly entry: string; readonly gzipped: number }> = []
  for (const entry of await Effect.runPromise(Effect.provide(entries(), BunServices.layer))) {
    if (entry.subpath in outside || !/^\.\/([A-Z]\w*|types\/\w+)$/.test(entry.subpath)) continue
    const { gzipped } = await Effect.runPromise(build(entry.file, { external: OUTSIDE, conditions: [SOURCE] }))
    rows.push({ entry: entry.subpath, gzipped })
  }
  write("bytes-per-import.json", {
    command:
      "bench/lib/bytes.ts build of each module's and each type's entry (bench/configs/rewrite.json bytes.outside left out)",
    rows
  })
}

// Commits per day: every commit on every branch of this repository, by the day of its author date.
{
  const counts = new Map<string, number>()
  for (const day of sh("git log --all --format=%ad --date=short").split("\n")) {
    counts.set(day, (counts.get(day) ?? 0) + 1)
  }
  write("commits-per-day.json", {
    command: "git log --all --format=%ad --date=short, counted per day",
    days: [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([day, commits]) => ({ day, commits }))
  })
}

// The catalog's coverage: for each feature group (catalog §B) and each of the 33 types, how many rows draw it.
{
  const { keys, names } = await import("../src/types.ts")
  const catalog = (await import("../src/catalog.json", { with: { type: "json" } })).default as ReadonlyArray<{
    readonly id: string
    readonly group: string
    readonly types: ReadonlyArray<string>
  }>
  // The type groups (catalog §A) are named by their types; the rest are the feature groups.
  const typeGroups = new Set(Object.values(names))
  const groups = [...new Set(catalog.map((r) => r.group))].filter((g) => !typeGroups.has(g))
  write("catalog-coverage.json", {
    command: "apps/docs/src/catalog.json: the feature groups' rows, counted by group and by each type a row names",
    groups: groups.map((group) => ({
      group,
      rows: catalog.filter((r) => r.group === group).length,
      types: Object.fromEntries(
        keys.map((k) => [k, catalog.filter((r) => r.group === group && r.types.includes(k)).length])
      )
    }))
  })
}

// The agent sessions: what each answered when recorded.
{
  const { session } = await import("../examples/code/mcp-agent-fix.ts")
  write("mcp-agent-fix.session.json", {
    command: "the session in apps/docs/examples/code/mcp-agent-fix.ts, run once",
    turns: await Effect.runPromise(session)
  })
}
{
  const { session } = await import("../examples/code/mcp-look-png.ts")
  write("mcp-look-png.session.json", {
    command: "the session in apps/docs/examples/code/mcp-look-png.ts, run once",
    turns: await Effect.runPromise(session)
  })
}
{
  const { exchange } = await import("../examples/code/mcp-client-config.ts")
  write("mcp-client-config.session.json", {
    command: "effect-diagram mcp, sent initialize and tools/list (apps/docs/examples/code/mcp-client-config.ts)",
    turns: exchange()
  })
}
