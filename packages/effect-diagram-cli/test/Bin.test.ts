/**
 * The bin on Bun with its own files: it serves every built-in type (the library's registry, `effect-diagram/Types`),
 * and what it prints on stdout and stderr, and its exit code.
 */
import { afterAll, describe, expect, it } from "@effect/vitest"
import * as Types from "effect-diagram/Types"
import { spawnSync } from "node:child_process"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"

const BIN = new URL("../bin/effect-diagram.ts", import.meta.url).pathname
const bin = (...argv: ReadonlyArray<string>) => {
  const r = spawnSync("bun", ["--conditions=@effect-diagram/source", BIN, ...argv], { encoding: "utf8" })
  return { status: r.status, stdout: r.stdout, stderr: r.stderr }
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bin-"))
const at = (name: string, text?: string) => {
  const file = path.join(dir, name)
  if (text !== undefined) fs.writeFileSync(file, text)
  return file
}

describe("bin", () => {
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

  it("serves every built-in type, each once", () => {
    const served = bin("types").stdout.trim().split("\n").map((line) => line.slice(0, line.indexOf(":")))
    expect(served).toEqual(Types.all.map((codec) => codec.diagram.name))
    expect(new Set(served).size).toBe(33)
  })

  it("a failure is one line on stderr and exit 1, never a stack; problems are the answer on stdout", () => {
    const missing = at("missing.mmd")
    expect(bin("check", missing)).toEqual({
      status: 1,
      stdout: "",
      stderr: `effect-diagram: cannot read ${missing}: no such file or folder\n`
    })
    const bare = at("dangling.json", JSON.stringify({ nodes: [{ id: "a" }], edges: [{ from: "a", to: "zz" }] }))
    const failed = bin("check", bare, "--type", "flowchart")
    expect([failed.status, JSON.parse(failed.stdout).ok]).toEqual([1, false])
    expect(failed.stderr).toMatch(new RegExp(`^effect-diagram: ${bare}: 1 error, the first dangling-ref at [^\n]+\n$`))
    expect(bin("check")).toEqual({
      status: 1,
      stdout: "",
      stderr: "effect-diagram: Missing required argument: diagram (see effect-diagram check --help)\n"
    })
    // `--devtools` after `--` is a positional argument, not stripped as a devtools flag.
    const afterSep = bin("check", "--", "--devtools")
    expect(afterSep.status).toBe(1)
    expect(afterSep.stderr).toContain("cannot read --devtools")
    // Removed `when.state` selector field is refused by `--look`.
    const sample = at("ok.mmd", "flowchart LR\n  a --> b\n")
    const badLook = bin(
      "draw",
      sample,
      "--look",
      JSON.stringify({ rules: [{ when: { state: "focus" }, set: { fill: "danger" } }] })
    )
    expect(badLook.status).toBe(1)
    expect(badLook.stderr).toContain("state")
  }, 30_000)
})
