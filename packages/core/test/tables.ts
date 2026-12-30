/** A graph type for the tests of `kit/Table`: a shop floor with its rooms, the machines in them and the belts between, and
 * what a test asks of its drawing, found by part. */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Table from "@effect-diagram/core/kit/Table"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { isPath, measured } from "./fixtures.ts"
import { look } from "./sheets.ts"

export interface Machine {
  readonly id?: string
  readonly label?: string
  readonly link?: string
  /** The room it is in. */
  readonly parent?: string
}
export interface Room {
  readonly id: string
  readonly label?: string
  /** The room this one is in. */
  readonly parent?: string
}
export interface Belt {
  readonly id?: string
  readonly from: string
  readonly to: string
  readonly label?: string
  readonly length?: number
}
export interface Floor {
  readonly title?: string
  readonly machines?: ReadonlyArray<Machine>
  readonly rooms?: ReadonlyArray<Room>
  readonly belts?: ReadonlyArray<Belt>
  readonly notes?: ReadonlyArray<{ readonly id: string; readonly text: string; readonly for?: string }>
}

/** What a test has the type draw a machine, a room and a belt as, and what else its table says. */
export interface Draws extends Partial<Table.Table<Floor>> {
  readonly machine?: ((m: Machine) => Table.Drawn | string | undefined) | undefined
  readonly room?: ((r: Room) => Table.Drawn | string | undefined) | undefined
  readonly belt?: ((b: Belt) => Table.Line) | undefined
}

const plain = () => ({})

/** The table of the floor: its machines boxes, its rooms boxes round them, and its belts arrows, unless said. */
export const table = ({ belt = plain, machine = plain, room, ...own }: Draws = {}): Table.Table<Floor> => ({
  name: "floor",
  kind: "floor plan",
  draws: (m) => ({
    machines: Table.parts(["machine", "machines"], m.machines, machine),
    rooms: room === undefined ? Table.groups(m.rooms) : Table.parts(undefined, m.rooms, room),
    belts: Table.lines(["belt", "belts"], m.belts, belt)
  }),
  ...own
})

/** The floor as a type to draw. */
export const floor = (draws?: Draws): Diagram.Drawable<Floor> => Table.graph(table(draws))

/** Machines of these ids. */
export const machines = (...ids: ReadonlyArray<string>): ReadonlyArray<Machine> => Array.map(ids, (id) => ({ id }))

/** The floor drawn in the look of `sheets.ts`, with every problem found. */
export const draw = (
  model: Floor,
  draws?: Draws,
  options?: Diagram.DrawOptions
): Effect.Effect<Diagram.Drawn<Floor>> =>
  Effect.provide(Effect.orDie(Diagram.draw(floor(draws), model, { look, ...options })), measured)

/** What is said of a drawing: each problem's code, place and message. */
export const said = (
  { problems }: Diagram.Drawn<Floor>
): ReadonlyArray<readonly [Problem.Problem["code"], at: string, message: string]> =>
  Array.map(problems, (p) => [p.code, p.at, p.message])

/** The parts drawn, once each, by name. */
export const partsOf = (scene: Scene.Scene): ReadonlyArray<string> =>
  Array.sort(
    Array.dedupe(Array.flatMap(scene.marks, (m) => (m.part === undefined ? [] : [m.part]))),
    String.Order
  )

/** Whether one box is within the other, all of it. */
export const isIn = (inner: Scene.Box, outer: Scene.Box): boolean =>
  inner.x >= outer.x && inner.x + inner.width <= outer.x + outer.width &&
  inner.y >= outer.y && inner.y + inner.height <= outer.y + outer.height

/** The marks of the line named `id`: the line itself first, then its ends. */
export const lineOf = (scene: Scene.Scene, id: string): ReadonlyArray<Scene.Path> =>
  Array.filter(Array.filter(scene.marks, isPath), (m) => m.id === id || String.startsWith(m.id, `${id}#`))

/** How far a point is from a box, 0 inside it. */
const far = (x: number, y: number, b: Scene.Box) =>
  Math.hypot(Math.max(b.x - x, 0, x - b.x - b.width), Math.max(b.y - y, 0, y - b.y - b.height))

/** The parts a line starts and ends at: whose box its first point, then its last, is nearest, the smaller of two alike. */
export const joined = (scene: Scene.Scene, id: string): ReadonlyArray<string | undefined> => {
  const boxes = Array.flatMap(scene.marks, (m) =>
    m.id === m.part && (m.role === "node" || m.role === "group")
      ? [{ part: m.part, box: Scene.bounds([m]) }]
      : [])
  const nearest = ([x = NaN, y = NaN]: ReadonlyArray<number>) =>
    Array.sort(
      boxes,
      Order.combine(
        Order.mapInput(Number.Order, ({ box }: (typeof boxes)[number]) => Number.round(far(x, y, box), 3)),
        Order.mapInput(Number.Order, ({ box }: (typeof boxes)[number]) => box.width * box.height)
      )
    )[0]?.part
  return Array.flatMap(lineOf(scene, id).slice(0, 1), (m) => {
    const points = m.outline.contours[0]?.points ?? []
    return [nearest(points.slice(0, 2)), nearest(points.slice(-2))]
  })
}
