// Step 2's gate (REWRITE.md at f57f40e5a): on all 33 types every mark falls in a declared part. Each example of the corpus is
// drawn, and each mark's `of` is looked up among the model's instances: the instance whose path is the longest start
// of it must leave no place in a list in the rest, so a mark of a node falls in that node and not in the diagram
// around it. A mark of a field, a node's label, falls in the node it's a field of.
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { readdirSync } from "node:fs"
import { Part } from "effect-diagram"
import { corpus } from "./harness.ts"
import { renderMermaid, typeOf } from "./reading.ts"

const ENDING = "-docs.json"
const names = readdirSync(new URL("./corpus/", import.meta.url))
  .filter((name) => name.endsWith(ENDING))
  .map((name) => name.slice(0, -ENDING.length))
  .sort()

/** Each mark of each example of a type that falls in no part of its own, as the example's place, the mark's id and its path. */
const unplaced = (name: string): ReadonlyArray<string> =>
  corpus(name).flatMap((text, example) => {
    const rendered = renderMermaid(text)
    if (Result.isFailure(rendered)) return []
    // The type an example draws as, which a corpus file's name doesn't always say: git draws as gitGraph.
    const { Model } = typeOf(rendered.success.type.name)
    const find = Part.find(Part.instances(Model, rendered.success.model))
    return rendered.success.picture.marks.flatMap((mark) => {
      const found = find(mark.of)
      const rest = mark.of.slice(found?.of.length ?? 0)
      return found !== undefined && rest.every((key) => typeof key === "string") ? [] : [`${example} ${mark.id} ${mark.of.join(".")}`]
    })
  })

describe("the parts of every type", () => {
  it("are the 33 types of the corpus", () => {
    expect(names).toHaveLength(33)
  })

  it.each(names)("%s: every mark falls in a part", (name) => {
    expect(unplaced(name)).toEqual([])
  })
})
