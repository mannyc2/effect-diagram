/**
 * The ways a type's parts are placed, each a value of one family: a graph's, which places a diagram's nodes, frames
 * and lines, and a tree's, which places a tree's nodes. Each is its own module, so a page ships only the ones it
 * draws with: a flowchart's flow, columns, pinned and along, effect-diagram/layered's layered, the mind map's two
 * sides and its outline. Every algorithm of a family reads the same shared options (`Common`) beside its own, and
 * `choose` is the one rule for which of them draws.
 *
 * @since 0.1.0
 */
import type * as Arrange from "../internal/draw/Arrange.ts"
import type { Near } from "../internal/layout/Flow.ts"
import type { Indexed } from "../internal/layout/Indexed.ts"
import type * as Layout from "../internal/layout/Layout.ts"
import type { Diagram } from "../model/Diagram.ts"
import type { Problem } from "../model/Problem.ts"

/**
 * The families an algorithm belongs to: a graph's nodes and lines, or a tree's nodes.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Family = "graph" | "tree"

/**
 * What every algorithm of a family reads beside its own options, where the data or a form gives it: the way it
 * reads, how its lines bend, the space between two boxes side by side and between one rank and the next, and the
 * margin around it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Common = Layout.Common

/**
 * What a graph's algorithm is told beside the diagram: each node's least size, a drawing before to keep near, the
 * work its search may do, which ends of the lines meet a group's frame, and, as false, that it places boxes and
 * runs no line, where it can, for a drag's probe.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Placing = Readonly<{
  sizes: Arrange.Sizes
  near?: Near | undefined
  effort?: number | undefined
  meets?: ReadonlyArray<Readonly<{ from?: string | undefined; to?: string | undefined }> | undefined> | undefined
  lines?: boolean | undefined
}>

/**
 * A way to place a graph: its name, as a diagram's data names it, what keeps it from placing a diagram (left out,
 * the checks of the layout of its name), where it puts each box, frame and line, and how it runs the lines where it
 * has a way of its own.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Graph {
  readonly family: "graph"
  readonly name: string
  readonly check?: ((diagram: Diagram) => ReadonlyArray<Problem>) | undefined
  readonly place: (checked: Indexed, placing: Placing) => Arrange.Placement
  readonly route?: Arrange.Router | undefined
}

/**
 * A tree as a tree's algorithm reads it: each node's size, its children in order.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Sized = Readonly<{ width: number; height: number; children: ReadonlyArray<Sized> }>

/**
 * A way to place a tree: its name, where each node hangs, the middle of its top, root first and then each child's in
 * turn, and how the type runs the line from a node to each child: from the side it faces, or down a trunk at the
 * parent's left, as an outline.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Tree {
  readonly family: "tree"
  readonly name: string
  readonly lines: "sides" | "outline"
  readonly place: (root: Sized, common: Common) => ReadonlyArray<Readonly<{ x: number; y: number }>>
}

/**
 * Any algorithm, of either family: what a host gives a type by its name.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Any = Graph | Tree

/**
 * The algorithm that draws: the one given, a host's, where it's of the family; else the type's own the data names;
 * else the type's first.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const choose = <A extends Any>(own: readonly [A, ...ReadonlyArray<A>], named: string | undefined, given?: Any | undefined): A =>
  given !== undefined && isLike(given, own[0]) ? given : (own.find((algorithm) => algorithm.name === named) ?? own[0])

const isLike = <A extends Any>(given: Any, like: A): given is A => given.family === like.family
