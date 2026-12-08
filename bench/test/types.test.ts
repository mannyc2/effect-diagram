import { describe, expect, it } from "@effect/vitest"
import * as Types from "effect-diagram/Types"
import { typeFolder, typeNames } from "../lib/workspace.ts"

// The bench's family list (bench/lib/workspace.ts FAMILIES) names exactly the package's built-in types.
describe("the bench's built-in types", () => {
  it("are the package's, by name", () => {
    expect(typeNames()).toEqual(Types.all.map((codec) => codec.diagram.name).sort())
  })
  it("map to the package's folders", () => {
    expect(typeNames().map(typeFolder).sort()).toEqual([...Types.folders].sort())
  })
})
