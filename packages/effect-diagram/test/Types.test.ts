/** The registry: every folder under src/types, once and in order, each by that folder's own Mermaid module. */
import { describe, expect, it } from "@effect/vitest"
import * as Types from "effect-diagram/Types"
import * as fs from "node:fs"

const folders = fs.readdirSync(new URL("../src/types", import.meta.url)).filter((name) => !name.includes(".")).sort()

describe("Types", () => {
  it("holds every folder under src/types, in order: a type that lands is registered", () => {
    expect(Types.folders).toEqual(folders)
    expect(folders.every(Types.isFolder)).toBe(true)
    expect(Types.isFolder("toString")).toBe(false)
  })

  it("gives each folder its own Mermaid module, and every codec once", async () => {
    for (const folder of Types.folders) {
      const own = await import(`../src/types/${folder}/mermaid.ts`)
      expect(Types.byFolder[folder].mermaid).toBe(own.mermaid)
      expect(Types.byFolder[folder].grammar).toBe(own.grammar)
    }
    expect(new Set(Types.all.map((codec) => codec.diagram.name)).size).toBe(folders.length)
  })
})
