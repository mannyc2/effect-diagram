/**
 * Every entry point of the package is held to a byte budget in bench/budgets.json, or is listed there with the
 * reason its bytes aren't counted, so an entry point added later can't go without one.
 */
import { describe, expect, it } from "@effect/vitest"
import budgets from "../bench/budgets.json" with { type: "json" }
import manifest from "../package.json" with { type: "json" }

/** The file an entry point names for this repo, which reads the package as source. */
const sourceOf = (target: string | Readonly<{ "@effect-diagram/source": string }>): string => (typeof target === "string" ? target : target["@effect-diagram/source"])

/** Every entry point by name with its file. */
const exported = new Map(Object.entries(manifest.exports).map(([name, target]) => [name, sourceOf(target).replace(/^\.\//, "")] as const))

/** A budget's entry point: its key, without the use a second budget of the same entry point names after a comma. */
const entryOf = (key: string): string => key.replace(/,.*$/, "")

describe("the byte budgets", () => {
  const held = Object.entries(budgets.bytes.entries)
  const outside = Object.keys(budgets.bytes.outside)

  it("hold every entry point of the package, or say why its bytes aren't counted", () => {
    const named = new Set([...held.map(([key]) => entryOf(key)), ...outside])
    // The root, the board with its browser wiring and stylesheet, the types, Mermaid, the data formats, the drag,
    // the score with its review, act kit, Seek and scene, the layered algorithm, the testing helpers, the examples
    // and the lint rule; then the Effect UI presenter, the PNG and its service, the command line and the MCP server.
    // HISTORY.md says when each came.
    expect(exported.size).toBe(22)
    expect([...exported.keys()].filter((name) => !named.has(name))).toEqual([])
  })

  it("name no entry point the package doesn't have, and none both ways", () => {
    expect([...held.map(([key]) => entryOf(key)), ...outside].filter((name) => !exported.has(name))).toEqual([])
    expect(held.map(([key]) => entryOf(key)).filter((name) => outside.includes(name))).toEqual([])
  })

  it("measure the file package.json gives each entry point", () => {
    expect(held.filter(([key, entry]) => entry.file !== exported.get(entryOf(key))).map(([key]) => key)).toEqual([])
  })

  it("give each a budget above nothing", () => {
    expect(held.filter(([, entry]) => !(entry.budget > 0)).map(([key]) => key)).toEqual([])
  })
})
