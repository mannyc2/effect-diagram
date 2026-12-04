import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as fs from "node:fs"
import * as path from "node:path"
import { pets } from "../fixtures/first-drawing.ts"

// The READMEs' first drawing is bench/fixtures/first-drawing.ts, word for word, and it draws.
const root = path.resolve(import.meta.dirname, "../..")
const fixture = fs.readFileSync(path.join(root, "bench/fixtures/first-drawing.ts"), "utf8").trim()
const block = (readme: string): string | undefined =>
  /<!-- first drawing: bench\/fixtures\/first-drawing\.ts -->\s*```ts\n([\s\S]*?)```/.exec(
    fs.readFileSync(path.join(root, readme), "utf8")
  )?.[1]?.trim()

describe("the READMEs' first drawing", () => {
  it.each(["README.md", "packages/effect-diagram/README.md"])("%s shows bench/fixtures/first-drawing.ts", (readme) => {
    expect(block(readme)).toBe(fixture)
  })
  it.effect("draws a pie with no error", () =>
    Effect.gen(function*() {
      const { problems, svg } = yield* pets
      expect(problems.filter((p) => p.severity === "error")).toEqual([])
      expect(svg.startsWith("<svg")).toBe(true)
      expect(svg).toContain("Dogs")
    }))
})
