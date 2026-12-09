import { describe, expect, it } from "@effect/vitest"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { typeFolder, typeNames } from "../lib/families.ts"

// The bench's family list (bench/lib/families.ts FAMILIES) names exactly the package's built-in types.
describe("the bench's built-in types", () => {
  it("are the package's, by name", () => {
    expect(typeNames()).toEqual(Array.sort(Array.map(Types.all, (codec) => codec.diagram.name), String.Order))
  })
  it("map to the package's folders", () => {
    expect(Array.sort(Array.map(typeNames(), typeFolder), String.Order)).toEqual(
      Array.sort(Types.folders, String.Order)
    )
  })
})
