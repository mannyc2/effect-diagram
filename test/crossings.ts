import { Result } from "effect"
import type { Type } from "effect-diagram"
import { TestPicture, TestStates } from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types"

type Point = TestPicture.Point

/** The scene a flowchart's drawing lays out, and one of its lines: what `crossingsIn` counts the crossings of. */
type Scene = Flowchart.Drawing["scene"]
type Edge = Scene["edges"][number]

const turn = (a: Point, b: Point, c: Point): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)

/** Which side of a line a point is on: none where it lies on the line, to within the arithmetic's own error. */
const side = (value: number): number => (Math.abs(value) < 1e-6 ? 0 : Math.sign(value))

/** Whether two pieces cross: two lines that share a run and part, a hair apart in the last digits, don't. */
const meet = (a: Point, b: Point, c: Point, d: Point): boolean =>
  side(turn(a, b, c)) * side(turn(a, b, d)) < 0 && side(turn(c, d, a)) * side(turn(c, d, b)) < 0

/** A straight piece of a line, and the box around it. */
type Piece = Readonly<{ from: Point; to: Point; left: number; right: number; top: number; bottom: number }>

/** A line as its pieces, in the order of their left sides, and how wide the widest is. */
type Line = Readonly<{ pieces: ReadonlyArray<Piece>; widest: number }>

const lineOf = (edge: Edge): Line => {
  const points = edge.curves.flatMap((curve) => TestPicture.sample(curve, 16))
  const pieces = points.slice(1).map((to, i): Piece => {
    const from = points[i] ?? to
    return { from, to, left: Math.min(from.x, to.x), right: Math.max(from.x, to.x), top: Math.min(from.y, to.y), bottom: Math.max(from.y, to.y) }
  })
  pieces.sort((a, b) => a.left - b.left)
  return { pieces, widest: Math.max(0, ...pieces.map((piece) => piece.right - piece.left)) }
}

/** The first of the pieces whose left side is at or past x. */
const firstFrom = (pieces: ReadonlyArray<Piece>, x: number): number => {
  let [low, high] = [0, pieces.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if ((pieces[middle]?.left ?? Infinity) < x) low = middle + 1
    else high = middle
  }
  return low
}

/** Whether two lines cross: each piece of one is held only to the pieces of the other whose boxes meet its own. */
const cross = (a: Line, b: Line): boolean =>
  a.pieces.some((piece) => {
    for (let at = firstFrom(b.pieces, piece.left - b.widest); at < b.pieces.length; at++) {
      const other = b.pieces[at]
      if (other === undefined || other.left > piece.right) return false
      const overlaps = other.right >= piece.left && other.top <= piece.bottom && piece.top <= other.bottom
      if (overlaps && meet(piece.from, piece.to, other.from, other.to)) return true
    }
    return false
  })

/** How many pairs of a drawing's lines cross each other. */
export const crossingsIn = (scene: Scene): number => {
  const lines = scene.edges.map(lineOf)
  let count = 0
  lines.forEach((line, i) => lines.slice(0, i).forEach((other) => (count += cross(line, other) ? 1 : 0)))
  return count
}

/** The diagram with its nodes and edges written in another order, by a seed. */
export const shuffled = (diagram: Flowchart.Model, seed: number): Flowchart.Model => {
  const next = TestStates.random(seed * 2654435761 % 4294967296)
  const mixed = <T>(items: ReadonlyArray<T>): ReadonlyArray<T> => {
    const out = [...items]
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1))
      const held = out[i] as T
      out[i] = out[j] as T
      out[j] = held
    }
    return out
  }
  return { ...diagram, nodes: mixed(diagram.nodes), edges: mixed(diagram.edges) }
}

/** How many pairs of a flowchart's lines cross, drawn as `Flowchart.drawing` draws it with the options given. */
export const crossingsOf = (diagram: Flowchart.Model, options: Type.Drawing = {}): number =>
  crossingsIn(Result.getOrThrow(Flowchart.drawing(diagram, options)).scene)
