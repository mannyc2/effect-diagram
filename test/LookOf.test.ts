// Each type's layout options are a Schema on its module, `Layout`, the options its draw reads today and no more
// (REWRITE.md at f57f40e5a, step 4, item 11), and `Figure.lookOf(module)` is the Schema of that type's look: rules, notes and
// selections over its parts, sorts by their fields, and its layout. Twenty random looks of each type's draw every
// example of it in the corpus, a look's words' size reaches the draw, and a misspelt option fails with the names
// listed.
import { describe, expect, it } from "@effect/vitest"
import { Arbitrary, Effect, Result, Schema } from "effect"
import { Figure, type Look, Problem, type Type } from "effect-diagram"
import * as Types from "effect-diagram/types"
import { CORPUS, examples } from "./reading.ts"

const strict = { errors: "all", onExcessProperty: "error" } as const

/** A type's module with its layout options, as `Figure.lookOf` takes it, and its type. */
type Laid = Parameters<typeof Figure.lookOf>[0] & Readonly<{ type: Type.Any }>

/** Every type's module, each named here so one without its `Layout` fails to compile. */
const MODULES: ReadonlyArray<Laid> = [
  Types.Agentflow, Types.Architecture, Types.Block, Types.C4, Types.Class, Types.Cynefin, Types.Er, Types.EventModeling,
  Types.Flowchart, Types.Gantt, Types.GitGraph, Types.Info, Types.Ishikawa, Types.Journey, Types.Kanban, Types.Mindmap,
  Types.Packet, Types.Pie, Types.Quadrant, Types.Radar, Types.Railroad, Types.Requirement, Types.Sankey, Types.Sequence,
  Types.State, Types.Swimlane, Types.Timeline, Types.TreeView, Types.Treemap, Types.Usecase, Types.Venn, Types.Wardley,
  Types.XyChart
]

const BY_NAME: ReadonlyMap<string, Laid> = new Map(MODULES.map((module) => [module.type.name, module]))

/** The types whose draw reads the words' size a look may set. */
const SIZED = [
  "cynefin", "eventmodeling", "gantt", "gitGraph", "info", "ishikawa", "journey", "kanban", "mindmap", "packet", "pie",
  "quadrantChart", "radar", "railroad", "sankey", "sequence", "timeline", "treeView", "treemap", "venn", "wardley", "xychart"
]

/** The problems a look has under a type's look Schema, decoded strictly. */
const problemsOf = (module: Laid, value: unknown): ReadonlyArray<Problem.Problem> => {
  const decoded = Schema.decodeUnknownResult(Figure.lookOf(module))(value, strict)
  return Result.isSuccess(decoded) ? [] : Problem.fromIssue(decoded.failure.issue)
}

describe("Figure.lookOf", () => {
  it("is every type's, each module giving its Layout", () => {
    expect(MODULES.length).toBe(33)
    const drawn = new Set(CORPUS.flatMap((name) => examples(name).map(({ module }) => module.type.name)))
    expect([...BY_NAME.keys()].sort()).toEqual([...drawn].sort())
    for (const module of MODULES) expect(Schema.isSchema(module.Layout), module.type.name).toBe(true)
  })

  it.each(CORPUS)("%s: twenty random looks of its type draw every example", (name) => {
    const failed: Array<string> = []
    for (const { at, module, model } of examples(name)) {
      const laid = BY_NAME.get(module.type.name)
      if (laid === undefined) throw new Error(`No module is named ${module.type.name}`)
      const looks: ReadonlyArray<Look.Look> = Effect.runSync(Arbitrary.sampleEffect(Arbitrary.schema(Figure.lookOf(laid)), { count: 20, seed: `${name} ${at}`, size: 6 }))
      looks.forEach((look, index) => {
        try {
          Figure.draw(Figure.make(module, look), model)
        } catch (error) {
          failed.push(`${at} look ${index}: ${String(error)} ${JSON.stringify(look)}`)
        }
      })
    }
    expect(failed).toEqual([])
  })

  it("draws with a look's words' size, where the call gives none, on each type whose draw reads it", () => {
    const first = new Map<string, ReturnType<typeof examples>[number]>()
    for (const name of CORPUS) for (const example of examples(name)) if (!first.has(example.module.type.name)) first.set(example.module.type.name, example)
    for (const name of SIZED) {
      const laid = BY_NAME.get(name)
      const example = first.get(name)
      if (laid === undefined || example === undefined) throw new Error(`No example of ${name}`)
      const { module, model } = example
      const look = Schema.decodeUnknownSync(Figure.lookOf(laid), strict)({ layout: { size: 20 } })
      expect(Figure.draw(Figure.make(module, look), model), name).toEqual(module.type.draw(model, { size: 20 }))
      expect(Figure.draw(Figure.make(module, look), model, { size: 11 }), name).toEqual(module.type.draw(model, { size: 11 }))
    }
  })

  it("fails a misspelt layout option, decoded strictly, with the type's options listed", () => {
    const [problem, ...rest] = problemsOf(Types.Pie, { layout: { sise: 12 } })
    expect(rest).toEqual([])
    expect(problem).toMatchObject({ code: "unknown-key", path: "layout.sise", fix: "Change the key to `\"size\"`" })
    expect(problem?.what).toContain("`\"size\"`")
    expect(problemsOf(Types.Pie, { layout: { size: 2 } })).toMatchObject([{ path: "layout.size" }])
    expect(problemsOf(Types.Pie, { layout: { size: 12 }, rules: [{ select: { slice: "Dogs" }, set: { fill: "accent" } }] })).toEqual([])
    expect(problemsOf(Types.Flowchart, { layout: { size: 12 } })).toMatchObject([{ path: "layout.size", what: "The type has no layout options yet, so a look's layout names none" }])
    expect(problemsOf(Types.Flowchart, { layout: {}, rules: [{ select: "node", set: { grow: 1.2 } }] })).toEqual([])
  })
})
