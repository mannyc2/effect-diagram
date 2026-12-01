// Every key of the config a Mermaid reader reads, read as the hand reads read it (REWRITE.md at f57f40e5a, step 3: each config
// section decodes through one lenient Schema, which must read every config as the reads it replaces did). The
// cases are test/configs/Configs.ts, a text for each value of each key that tells one read from another: a good
// value, the wrong kind, each bound and just past it, a word outside a set, the infinities and NaN, and the section
// given as a number. For each, what `effect-diagram/mermaid` reads: the model as JSON, with a number JSON can't
// write as its name, or the codes of the problems where the read fails. `UPDATE_CONFIGS=1` writes
// test/configs/read.json, a case to a line, so a read that moves is one line of the diff; it was written with the hand reads, before any moved onto a Schema.
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { Mermaid } from "effect-diagram/mermaid"
import { CONFIGS, type Reader } from "./configs/Configs.ts"

const KEPT = fileURLToPath(new URL("./configs/read.json", import.meta.url))

/** The text read by the grammar the reader names: its model, or the problems that keep it from being read. */
const decode = (reader: Reader, text: string): Result.Result<unknown, Readonly<{ problems: ReadonlyArray<Readonly<{ code: string }>> }>> => Mermaid[reader].decode(text)

/** A number JSON writes as `null`, written as its name, so that NaN and the infinities are told apart. */
const named = (_key: string, value: unknown): unknown => (typeof value === "number" && !Number.isFinite(value) ? String(value) : value)

describe("each key of a Mermaid config", () => {
  it("is read as the hand reads read it", () => {
    const found: Record<string, unknown> = {}
    for (const [name, each] of Object.entries(CONFIGS)) {
      found[name] = Result.match(decode(each.reader, each.text), {
        onFailure: (error) => ({ problems: error.problems.map((problem) => problem.code) }),
        onSuccess: (model) => ({ model })
      })
    }
    const read: Record<string, unknown> = JSON.parse(JSON.stringify(found, named))
    if (process.env["UPDATE_CONFIGS"] === "1") writeFileSync(KEPT, `{\n${Object.entries(read).map(([name, each]) => `  ${JSON.stringify(name)}: ${JSON.stringify(each)}`).join(",\n")}\n}\n`)
    expect(read).toEqual(JSON.parse(readFileSync(KEPT, "utf8")))
  })
})
