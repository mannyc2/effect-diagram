/**
 * The conventions scan (`scripts/conventions.ts`, REWRITE.md at f57f40e5a, step 1), held to its counts, which only fall. A row
 * with more findings than `scripts/conventions.json` keeps fails and lists its findings; a row with fewer fails until
 * its count is written down, so a mend's saving can't be spent later:
 *
 *   UPDATE_CONVENTIONS=1 bun x vitest run test/Conventions.test.ts
 */
import { BunFileSystem, BunPath } from "@effect/platform-bun"
import { describe, expect, it } from "@effect/vitest"
import { Config, Effect, FileSystem, Layer, Path } from "effect"
import { asked, counts, keptPath, ROWS, scan, write } from "../scripts/conventions.ts"

const Platform = Layer.mergeAll(BunFileSystem.layer, BunPath.layer)

const { found, now, kept } = await Effect.gen(function*() {
  const [fs, path, file, update] = yield* Effect.all([
    FileSystem.FileSystem,
    Path.Path,
    keptPath,
    Config.String("UPDATE_CONVENTIONS").pipe(Config.withDefault(""))
  ])
  const found = yield* scan(path.join(import.meta.dirname, ".."))
  const now = counts(found)
  const kept: Readonly<Record<string, number>> = JSON.parse(yield* fs.readFileString(file))
  if (update === "1") {
    const rose = ROWS.filter((row) => now[row] > (kept[row] ?? 0))
    if (rose.length > 0) return yield* Effect.fail(new Error(`A count only falls, and these rose: ${rose.join(", ")}`))
    yield* write(now)
  }
  return { found, now, kept }
}).pipe(Effect.provide(Platform), Effect.runPromise)

describe("the conventions scan", () => {
  it("counts each row it keeps", () => {
    expect(Object.keys(kept)).toEqual([...ROWS])
  })

  it.each(ROWS)("finds no more %s than are kept", (row) => {
    expect(now[row] > (kept[row] ?? 0) ? found[row] : [], asked(kept, now).join("\n")).toEqual([])
  })

  it("keeps each count it falls to", () => {
    expect(asked(kept, now).filter((said) => said.includes("Write"))).toEqual([])
  })
})
