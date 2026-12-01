/**
 * The tables `scripts/tables.ts` writes from the modules, as the entries give them: every type by its name, with its
 * model's Schema, through the `Types` service effect-diagram/types' `layerAll` provides, and each of Mermaid's kinds,
 * whose grammar holds its type and its keywords. A type knows no format.
 */
import { describe, expect, it } from "@effect/vitest"
import { Effect, Option, Schema } from "effect"
import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import type { Type } from "effect-diagram"
import { type Grammar, Mermaid } from "effect-diagram/mermaid"
import { layerAll, Types } from "effect-diagram/types"
import { GRAMMARS, grammarOf, readMermaid } from "./reading.ts"

/** The `Types` service as effect-diagram/types' `layerAll` provides it: every name it has, and the type it finds for a name. */
const types = Effect.runSync(Effect.gen(function*() {
  return yield* Types
}).pipe(Effect.provide(layerAll)))

/** The type the service finds for a name, or none. */
const named = (name: string): Option.Option<Type.AnyModule> => Effect.runSync(types.get(name).pipe(Effect.orDie))

/**
 * A text from the line that names its kind: its front matter, its `%%{…}%%` directives and its `%%` comments cut,
 * as Mermaid cuts them before it reads that line. It finds the line the reader reads in every text of the corpus.
 */
const opening = (text: string): string =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/^([ \t]*)---[ \t]*\n[\s\S]*?\n\1---[ \t]*(?:\n|$)/, "")
    .replace(/%%\{[\s\S]*?\}%%/g, "")
    .replace(/^[ \t]*%%[^\n]*$/gm, "")
    .replace(/^\s+/, "")

/** The kinds whose grammar's keywords a text's first line opens with, by the type each grammar holds. */
const kindsNaming = (first: string): ReadonlyArray<string> =>
  GRAMMARS.filter((grammar) => grammar.keywords.some(([, pattern]) => pattern.test(first))).map((grammar) => grammar.type.name)

/** Every text of Mermaid's docs, with the file it is in. */
const DOCS: ReadonlyArray<readonly [file: string, text: string]> = (() => {
  const folder = fileURLToPath(new URL("./corpus/", import.meta.url))
  return readdirSync(folder)
    .filter((name) => name.endsWith("-docs.json"))
    .flatMap((file) => (JSON.parse(readFileSync(folder + file, "utf8")) as ReadonlyArray<string>).map((text) => [file, text] as const))
})()

describe("the type table", () => {
  it("gives every name its type, which goes by that name, and its model's Schema", () => {
    expect(types.names.length).toBe(33)
    expect(new Set(types.names).size).toBe(33)
    for (const name of types.names) {
      const module = Option.getOrThrow(named(name))
      expect(module.type.name, name).toBe(name)
      expect(Schema.isSchema(module.Model), name).toBe(true)
    }
  })

  it("finds no type for a name it doesn't have, nor for one an object has from its prototype", () => {
    expect(types.names).not.toContain("not-a-type")
    expect(named("not-a-type")).toEqual(Option.none())
    expect(named("toString")).toEqual(Option.none())
  })

  it("has no module in src/types or src/internal/types import a format, a loader or a surface", () => {
    const importing = ["../src/types/", "../src/internal/types/"].flatMap((path) => {
      const folder = fileURLToPath(new URL(path, import.meta.url))
      return readdirSync(folder)
        .filter((file) => file.endsWith(".ts"))
        .filter((file) => /from "(\.\.\/)+(internal\/)?(mermaid|formats|load|cli|mcp)\//.test(readFileSync(folder + file, "utf8")))
        .map((file) => path + file)
    })
    expect(importing).toEqual([])
  })
})

describe("Mermaid's kinds", () => {
  it("give each type a grammar of Mermaid's that holds that type", () => {
    expect(GRAMMARS.map((grammar) => grammar.type.name).sort()).toEqual([...types.names].sort())
    for (const name of types.names) {
      expect(grammarOf(name).type, name).toBe(Option.getOrThrow(named(name)).type)
      expect(grammarOf(name).format, name).toBe("mermaid")
    }
  })

  it("are named by a text's first line, after its front matter, and none is named by a first line that names no kind", () => {
    const kindOf = (text: string): string | undefined => readMermaid(text).entries[0]?.type.name
    expect(kindOf("flowchart LR\n  a --> b")).toBe("flowchart")
    expect(kindOf("---\ntitle: Pets\n---\npie\n  \"a\": 1")).toBe("pie")
    // Mermaid's own name for the kind a line names is that of the first of the kind's keywords the line opens with.
    const mermaidName = (grammar: Grammar<any>, line: string): string | undefined => grammar.keywords.find(([, pattern]) => pattern.test(line))?.[0]
    expect(mermaidName(Mermaid.Flowchart, "flowchart LR")).toBe("flowchart-v2")
    expect(mermaidName(Mermaid.Pie, "pie")).toBe("pie")
    // Nor is a kind named by a first line that is a name an object has from its prototype.
    for (const text of ["flowchrt LR\n  a --> b", "", "toString", "constructor"]) {
      expect(readMermaid(text).problems.map((problem) => problem.code), JSON.stringify(text)).toEqual(["unknown-type"])
    }
  })

  it("are each named once in the Mermaid namespace", () => {
    expect(GRAMMARS.length).toBe(33)
    expect(new Set(GRAMMARS).size).toBe(33)
    expect(new Set(GRAMMARS.map((grammar) => grammar.type.name)).size).toBe(33)
  })

  it("never name a first line of Mermaid's docs by two kinds' keywords, so the kinds' order in the table doesn't matter", () => {
    for (const [file, text] of DOCS) {
      const first = opening(text)
      expect(kindsNaming(first).length, `${file}: ${first.slice(0, 40)}`).toBeLessThanOrEqual(1)
    }
    expect(DOCS.length).toBeGreaterThan(500)
  })

  it("read each text of Mermaid's docs as the one kind whose keywords its first line opens with, by that kind's grammar", () => {
    for (const [file, text] of DOCS) {
      const first = opening(text)
      const [entry] = readMermaid(text).entries
      const said = `${file}: ${first.slice(0, 40)}`
      expect(kindsNaming(first), said).toEqual([entry?.type.name])
      expect(entry?.reader, said).toBe(entry === undefined ? undefined : grammarOf(entry.type.name))
    }
  })
})
