/** What the tests of `kit/Graph` draw: a graph's parts, each from a word or two, and an engine that puts every part where the
 * test says, so each place in a picture is added up and not looked up. */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Kit from "@effect-diagram/core/kit/Graph"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as String from "effect/String"
import { isPath } from "./fixtures.ts"
import { attempt, drawnBy, look } from "./sheets.ts"

/** Where the engine's 0, 0 is drawn: past the margin, and below it past the title's one line of 28 and 12 more. */
export const X = 20
export const Y = 20 + 28 + 12

/** A node, `nodes/<id>`: a box with its id as its label, unless said. */
export const node = (id: string, own: Partial<Kit.NodeSpec> = {}): Kit.NodeSpec => ({
  key: `nodes/${id}`,
  id,
  element: { id },
  label: id,
  shape: "box",
  ...own
})

const keyOf = (name: string) => (String.includes("/")(name) ? name : `nodes/${name}`)

/** A line between two parts, a node by its id and a group by its key: `edges/<from>-<to>`, bare at both ends, unless said. */
export const edge = (from: string, to: string, own: Partial<Kit.EdgeSpec> = {}): Kit.EdgeSpec => {
  const id = own.id ?? `${from}-${to}`
  const ends = { from: keyOf(from), to: keyOf(to), head: "none", tail: "none" }
  return { key: `edges/${id}`, id, element: { id }, line: "solid", ...ends, ...own }
}

/** A group, `groups/<id>`, with no caption unless said. */
export const group = (id: string, own: Partial<Kit.GroupSpec> = {}): Kit.GroupSpec => ({
  key: `groups/${id}`,
  id,
  element: { id },
  ...own
})

/** A graph of the type `toy`, titled in one line, of the parts said. */
export const graph = (parts: Partial<Kit.Spec>): Kit.Spec => ({
  type: "toy",
  title: "T",
  nodes: [],
  edges: [],
  groups: [],
  ...parts
})

type At = readonly [x: number, y: number]
type ById<A> = Readonly<Record<string, A>>

/** Where each part goes, by its id, from the engine's own 0, 0; one not named is put at 0, 0, and a line gets no route. */
export interface Places {
  /** A node's middle. */
  readonly nodes?: ById<At>
  /** A group's box: x, y, width and height. */
  readonly groups?: ById<readonly [number, number, number, number]>
  /** A line's start, then six numbers a curve. */
  readonly lines?: ById<ReadonlyArray<number>>
  /** The middle of a line's label. */
  readonly labels?: ById<At>
  /** How wide and high the engine says its drawing is: 400 by 300 unless said. */
  readonly size?: At
  readonly honors?: ReadonlyArray<Layout.Tag>
  readonly unmet?: ReadonlyArray<Layout.Asked>
  readonly problems?: ReadonlyArray<Problem.Problem>
}

const idOf = (key: string) => String.replace(key, /^\w+\//, "")
const flat = <A>(of: ReadonlyArray<{ readonly id: string }>, by: ById<ReadonlyArray<A>> = {}, none: ReadonlyArray<A>) =>
  Array.flatMap(of, ({ id }) => by[idOf(id)] ?? none)

/** An engine named `put`, which puts each part where it is told. */
export const putting = ({ honors = [], problems, size: [width, height] = [400, 300], unmet = [], ...at }: Places) =>
  ({
    name: "put",
    honors,
    run: ({ edges, groups, nodes }) => {
      const middles = flat(nodes, at.nodes, [0, 0])
      return Effect.succeed({
        width,
        height,
        x: Float64Array.from(Array.filter(middles, (_, i) => i % 2 === 0)),
        y: Float64Array.from(Array.filter(middles, (_, i) => i % 2 === 1)),
        groups: Float64Array.from(flat(groups, at.groups, [0, 0, 0, 0])),
        routes: Array.map(edges, (e) => Float64Array.from(flat([e], at.lines, []))),
        labels: Float64Array.from(flat(edges, at.labels, [NaN, NaN])),
        unmet,
        problems
      })
    }
  }) satisfies Layout.Engine

/** What a graph is drawn in: 1000 wide in the tests' look, unless said. */
export interface Asks {
  readonly width?: number | undefined
  readonly settings?: Layout.Settings
  /** The rules added to the tests' look, or a look of the test's own. */
  readonly rules?: ReadonlyArray<Look.Rule>
  readonly look?: Look.Look
  readonly engines?: ReadonlyArray<Layout.Engine>
  readonly previous?: Diagram.DrawAttempt["previous"]
}

/** The attempt at a drawing that these ask for. */
export const context = (asks: Asks = {}): Diagram.DrawAttempt => ({
  ...attempt(
    "width" in asks ? asks.width : 1000,
    asks.settings,
    Look.merge(asks.look ?? look, { rules: asks.rules ?? [] })
  ),
  engines: asks.engines ?? [],
  previous: asks.previous
})

/** A graph measured, as its engine is given it. */
export const prepared = (parts: Partial<Kit.Spec>, asks?: Asks): Kit.Prepared =>
  Kit.prepare(graph(parts), context(asks))

/** A graph drawn with every part put where the test says. */
export const drawn = (parts: Partial<Kit.Spec>, places: Places = {}, asks: Asks = {}) =>
  Kit.draw(graph(parts), context({ engines: [putting(places)], ...asks }))

/** The lines a part draws in a role, in turn: a line, then its ends; a shape's outline, then its details. */
export const linesOf = (scene: Scene.Scene, part: string, role: Scene.Role = "edge"): ReadonlyArray<Scene.Path> =>
  Array.filter(drawnBy(scene, part, role), isPath)

/** A word so many times, with a space between each two. */
export const times = (word: string, count: number): string => Array.join(Array.replicate(word, count), " ")

/** Numbers to a thousandth, so that a sum can be compared with a drawing's. */
export const rounded = (numbers: ReadonlyArray<number>): ReadonlyArray<number> => Array.map(numbers, Number.round(3))

/** The points of an outline's first run, rounded: its start, then six numbers a curve. */
export const pointsOf = (mark: Scene.Path | undefined): ReadonlyArray<number> =>
  rounded(globalThis.Array.from(mark?.outline.contours[0]?.points ?? []))

/** A line's points in the engine's places, by its id. */
export const routeOf = (scene: Scene.Scene, id: string): ReadonlyArray<number> =>
  rounded(Array.map(pointsOf(linesOf(scene, `edges/${id}`)[0]), (v, i) => v - (i % 2 === 0 ? X : Y)))

/** A box's middle, in the engine's places. */
export const middleOf = ({ height, width, x, y }: Scene.Box): ReadonlyArray<number> =>
  rounded([x + width / 2 - X, y + height / 2 - Y])

/** The box round marks, rounded: x, y, width and height. */
export const roundOf = (...marks: ReadonlyArray<Scene.Mark | undefined>): ReadonlyArray<number> => {
  const { height, width, x, y } = Scene.bounds(Array.filter(marks, (m) => m !== undefined))
  return rounded([x, y, width, height])
}
