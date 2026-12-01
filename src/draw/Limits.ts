/**
 * How much a diagram from text a host doesn't control may ask for: the longest source, the most nodes and edges,
 * checked before any layout runs, the most marks and the longest SVG, checked before the drawing reaches the
 * page, with Pele's defaults where it has one, and a stack exhausted by deep nesting reported as a problem
 * instead of a crash; and how much work a layout may do, which a drawer of the context hands every drawing. A page that draws what its readers type stays responsive; for a time limit, draw in a worker the
 * page can stop.
 *
 * Portions ported from Pele 1.13.0 (src/core.ts), Copyright (c) 2026 kepano, MIT License; the licence's text
 * is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Context, Function, Result } from "effect"
import type { Picture } from "../model/Mark.ts"
import * as Problem from "../model/Problem.ts"
import { isPicture } from "../internal/model/IsPicture.ts"
import type * as Type from "./Type.ts"

/**
 * How much a diagram read from text may ask for: the longest source, the most nodes, edges and marks, the longest
 * SVG, and the most work its layout does, each `DEFAULT`'s where it's left out.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Limits = Readonly<{
  /** The longest source, in characters. */
  source?: number | undefined
  /** The most nodes a model may hold. */
  nodes?: number | undefined
  /** The most edges a model may hold. */
  edges?: number | undefined
  /** The most marks a drawing may have. */
  marks?: number | undefined
  /** The longest SVG, in characters. */
  output?: number | undefined
  /**
   * How much work a flow may do to find an order of its boxes that crosses few lines, counted as the boxes and the
   * pieces of line one round of its search visits, summed over every round. Past it, the flow keeps the best order
   * it has found, so every box is still placed. Each group's flow has as much of its own.
   */
  effort?: number | undefined
}>

/**
 * The limits every read keeps to, and the effort every drawing a drawer of the context makes takes: `DEFAULT`'s,
 * unless a caller provides others, as `Effect.provideService(Limits.Current, limits)`.
 *
 * @stability stable
 * @category services
 * @since 0.1.0
 */
export const Current = /* @__PURE__ */ Context.Reference<Limits>("effect-diagram/draw/Limits", { defaultValue: () => ({}) })

/**
 * The limits a read keeps to where a host gives none: 50,000 characters of source, 2,000 nodes, 5,000 edges, 20,000
 * marks and 4,000,000 characters of SVG, and 40,000 of a flow's work.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const DEFAULT = {
  /** Mermaid's own `maxTextSize`. */
  source: 50_000,
  /**
   * Pele and Mermaid have none, but layout grows faster than the nodes do: a flowchart of 2,000 nodes in a chain
   * takes about 2 seconds, and a random one of 500 nodes and 750 edges about 5.
   */
  nodes: 2_000,
  /**
   * Mermaid stops at 500, Pele at 5,000. `a & b --> c & d` multiplies: a 5,395-character flowchart of 400 nodes a
   * side is 160,000 edges.
   */
  edges: 5_000,
  /** What a page can hold as elements: a sequence of 5,000 messages draws as about 15,600. */
  marks: 20_000,
  /** Mermaid has none. A source within its limit can still ask for a drawing of many megabytes. */
  output: 4_000_000,
  /**
   * The flow's own budget, which it keeps where a host gives none: of the bench's graphs, only the 200-node graph and
   * the dense and deep stress graphs reach it.
   */
  effort: 40_000
} as const

const limit = (fields: Readonly<{ code: string; what: string; fix: string }>): Problem.Problem => Problem.make({
  code: fields.code,
  what: fields.what,
  why: "A diagram past its limits would stall the page it's drawn on",
  fix: fields.fix
})

const count = (value: number): string => value.toLocaleString("en-US")

/**
 * A problem if the text is longer than the limit allows.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const source = (text: string, limits: Limits = {}): Problem.Problem | undefined => {
  const most = limits.source ?? DEFAULT.source
  return text.length <= most
    ? undefined
    : limit({
      code: "too-long",
      what: `The source is ${count(text.length)} characters, past the limit of ${count(most)}`,
      fix: "Split it into smaller diagrams, or raise the `source` limit"
    })
}

/**
 * How many nodes and edges a model holds: by its type's own count, or by its `nodes` and `edges` lists.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const countOf = (type: Type.Any, model: unknown): Readonly<{ nodes?: number | undefined; edges?: number | undefined }> => {
  if (type.count !== undefined) return type.count(model)
  if (typeof model !== "object" || model === null) return {}
  const length = (key: string): number | undefined => {
    const list: unknown = Reflect.get(model, key)
    return Array.isArray(list) ? list.length : undefined
  }
  return { nodes: length("nodes"), edges: length("edges") }
}

/**
 * The problem where a model holds more edges than the limit allows: by its count where it was counted, or, where a
 * reader stopped at the limit because its syntax multiplies edges, as more than the limit.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const tooManyEdges = (most: number, edges?: number): Problem.Problem =>
  limit({
    code: "too-many-edges",
    what: edges === undefined ? `The diagram has more edges than the limit of ${count(most)}` : `The diagram has ${count(edges)} edges, past the limit of ${count(most)}`,
    fix: "Join fewer nodes with `&`, or raise the `edges` limit"
  })

/**
 * A problem if the model holds more nodes or more edges than the limits allow: before it's laid out.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const size = (type: Type.Any, model: unknown, limits: Limits = {}): Problem.Problem | undefined => {
  const { nodes, edges } = countOf(type, model)
  const mostNodes = limits.nodes ?? DEFAULT.nodes
  const mostEdges = limits.edges ?? DEFAULT.edges
  if (nodes !== undefined && nodes > mostNodes) {
    return limit({
      code: "too-many-nodes",
      what: `The diagram has ${count(nodes)} nodes, past the limit of ${count(mostNodes)}`,
      fix: "Split it into smaller diagrams, or raise the `nodes` limit"
    })
  }
  if (edges !== undefined && edges > mostEdges) return tooManyEdges(mostEdges, edges)
  return undefined
}

/**
 * A problem if the drawing has more marks than the limit allows: before it's written out.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const marks: {
  (limits?: Limits): (picture: Picture) => Problem.Problem | undefined
  (picture: Picture, limits?: Limits): Problem.Problem | undefined
} = /* @__PURE__ */ Function.dual((args) => isPicture(args[0]), (picture: Picture, limits: Limits = {}): Problem.Problem | undefined => {
  const most = limits.marks ?? DEFAULT.marks
  return picture.marks.length <= most
    ? undefined
    : limit({
      code: "too-many-marks",
      what: `The drawing has ${count(picture.marks.length)} marks, past the limit of ${count(most)}`,
      fix: "Split it into smaller diagrams, or raise the `marks` limit"
    })
})

/**
 * A problem if the SVG is longer than the limit allows.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const output = (svg: string, limits: Limits = {}): Problem.Problem | undefined => {
  const most = limits.output ?? DEFAULT.output
  return svg.length <= most
    ? undefined
    : limit({
      code: "too-large",
      what: `The drawing is ${count(svg.length)} characters of SVG, past the limit of ${count(most)}`,
      fix: "Split it into smaller diagrams, or raise the `output` limit"
    })
}

/**
 * The diagram nested so deeply that reading, checking or drawing it ran out of stack.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const TOO_DEEP: Problem.Problem = limit({
  code: "too-deep",
  what: "The diagram is nested too deeply to read or draw",
  fix: "Nest fewer groups inside each other"
})

/**
 * A step that fails with `too-deep` where it would have run out of stack, and throws anything else.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const guarded = <A>(run: () => Result.Result<A, Problem.InvalidDiagram>): Result.Result<A, Problem.InvalidDiagram> => {
  try {
    return run()
  } catch (error) {
    if (error instanceof RangeError) return Result.fail(Problem.InvalidDiagram.make({ problems: [TOO_DEEP] }))
    // oxlint-disable-next-line effect-diagram-src/throws -- what isn't a stack overflow is no refusal of this step's, so it goes on as it was thrown
    throw error
  }
}

/**
 * Fails with the problem, if there is one.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const within = (problem: Problem.Problem | undefined): Result.Result<void, Problem.InvalidDiagram> =>
  problem === undefined ? Result.succeed(undefined) : Result.fail(Problem.InvalidDiagram.make({ problems: [problem] }))
