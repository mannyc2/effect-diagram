// The drag's annotations are typed where a Schema writes them: Schema's Annotations interface declares each, so a
// names annotation that isn't a list of names, or a range that isn't numbers, fails to type-check (REWRITE.md at f57f40e5a, step 2).
import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { Drag } from "effect-diagram/drag"

describe("the drag's annotations", () => {
  it("are typed where a Schema writes them", () => {
    const names = Schema.String.annotate({ [Drag.names]: ["nodes", "groups"] })
    const slides = Schema.Number.annotate({ [Drag.draggable]: { least: 0, most: 1 } })
    const switches = Schema.Literals(["L", "R"]).annotate({ [Drag.draggable]: true })
    // @ts-expect-error A names annotation is the lists whose ids the field names, not one name.
    Schema.String.annotate({ [Drag.names]: "nodes" })
    // @ts-expect-error A range's bounds are numbers.
    Schema.Number.annotate({ [Drag.draggable]: { least: "0" } })
    expect([
      Schema.resolveAnnotations(names)?.[Drag.names],
      Schema.resolveAnnotations(slides)?.[Drag.draggable],
      Schema.resolveAnnotations(switches)?.[Drag.draggable],
    ]).toEqual([["nodes", "groups"], { least: 0, most: 1 }, true])
  })
})
