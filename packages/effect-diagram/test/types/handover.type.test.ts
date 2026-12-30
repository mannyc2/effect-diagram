/** What one part of the library gives, the next takes: a text read is drawn, and a drawing's ranges are written. */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import type * as Problem from "effect-diagram/Problem"
import type * as Svg from "effect-diagram/Svg"
import { Flowchart } from "effect-diagram/types/flowchart"
import type * as Flow from "effect-diagram/types/flowchart"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import type { Sequence } from "effect-diagram/types/sequence"
import { mermaid as sequence } from "effect-diagram/types/sequence/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"

describe("what one part gives, the next takes (4.0)", () => {
  it("a text read by several codecs is one of their models, not unknown", () => {
    const read = Mermaid.read([flowchart, sequence])("flowchart LR\n  a --> b")
    expectTypeOf(read).toEqualTypeOf<
      Result.Result<Mermaid.Read<Flow.Flowchart | Sequence>, Problem.DiagramError>
    >()
    expect(Result.isSuccess(read)).toBe(true)
  })

  it("a text read is drawn with the diagram it came with, whichever reader took it", () => {
    const read = Result.getOrThrow(Mermaid.read([flowchart, sequence])("sequenceDiagram\n  A->>B: hi"))
    const drawn = Diagram.draw(read.diagram, read.model)
    expectTypeOf<Effect.Success<typeof drawn>>().toEqualTypeOf<Diagram.Drawn<Flow.Flowchart | Sequence>>()
    expect(read.diagram).toBe(sequence.diagram)
  })

  it("responsive's ranges are taken whole by the writer", () => {
    const ranges = Diagram.responsive(Flowchart, Flowchart.guide.example, { min: 320, max: 640 })
    expectTypeOf<Effect.Success<typeof ranges>>().toExtend<Parameters<typeof Svg.responsive>[0]>()
    expect(Effect.isEffect(ranges)).toBe(true)
  })
})
