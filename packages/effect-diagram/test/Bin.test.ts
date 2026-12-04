/** The bin serves every built-in type: a type that lands adds its line to bin/types.ts. */
import { describe, expect, it } from "@effect/vitest"
import * as fs from "node:fs"
import { types } from "../bin/types.ts"

describe("bin", () => {
  it("serves every type under src/types, each once", () => {
    const folders = fs.readdirSync(new URL("../src/types", import.meta.url)).filter((name) => !name.includes("."))
    expect(folders).toHaveLength(33)
    expect(new Set(types.map((codec) => codec.diagram.name)).size).toBe(folders.length)
  })
})
