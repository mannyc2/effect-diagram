/**
 * The feature examples' own facts, read from this repository into examples/data, each file with the commit it read
 * (catalog §D: own data is written by a script, never by hand).
 *
 *   bun --conditions=@effect-diagram/source apps/docs/scripts/features.ts
 *
 * Agent sessions are recorded here too: each example's scripted session run once, its answers written down, so the
 * test that replays it compares against what was recorded.
 */
import * as Effect from "effect/Effect"
import { execSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { join } from "node:path"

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

// The agent sessions: what each answered when recorded.
{
  const { session } = await import("../examples/code/mcp-agent-fix.ts")
  write("mcp-agent-fix.session.json", {
    command: "the session in apps/docs/examples/code/mcp-agent-fix.ts, run once",
    turns: await Effect.runPromise(session)
  })
}
