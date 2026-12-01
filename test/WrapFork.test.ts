import { describe, expect, it } from "@effect/vitest"
import type { TestPicture } from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types"
import { BOX, drawn, type Scene } from "./flowchart-drawn.ts"

// The fork fault the site's guide found on Nov 10: where a flow wraps into rows right after a fork, as USPS
// Ship's does at the guide's width, the fork's two ways ran through the turn to the next row as two lines side
// by side, Flow.TRACK.gap apart, where they should be one line that splits where the ways part, on the next
// row. The smallest flow that shows it is a fork with two ways, at the end of a row that holds two steps: the
// only way to wrap it into two rows cuts both ways.

/**
 * A, then a fork into Yes and No, then After Yes: at 600 pixels a row holds two steps, so the rows break after the
 * fork. With `back`, No also leads back to the fork, a line drawn against its way through the same turn.
 */
const forked = (lines: "curved" | "square", back = false) =>
  Flowchart.make({
    title: "A fork at a row's end",
    nodes: { a: { label: "A" }, fork: { label: "Fork" }, yes: { label: "Yes" }, no: { label: "No" }, after: { label: "After" } },
    edges: [
      { from: "a", to: "fork" },
      { from: "fork", to: "yes" },
      { from: "fork", to: "no" },
      { from: "yes", to: "after" },
      ...(back ? [{ from: "no" as const, to: "fork" as const }] : [])
    ],
    layout: { type: "flow", lines, wrap: 600, node: BOX }
  })

const sceneOf = (lines: "curved" | "square", back = false): Scene => drawn(forked(lines, back)).scene

const boxOf = (scene: Scene, id: string): TestPicture.Box => {
  const found = scene.nodes.find((node) => node.id === id)
  if (found === undefined) throw new Error(`no box for ${id}`)
  return found.box
}

type Piece = Readonly<{ axis: "across" | "down"; at: number }>

/** The straight pieces of a line that run across or down, each at the height or the x it runs at. */
const piecesOf = (curves: ReadonlyArray<TestPicture.Curve>): ReadonlyArray<Piece> =>
  curves.flatMap((curve): ReadonlyArray<Piece> => {
    const points = [curve.start, curve.c1, curve.c2, curve.end]
    if (points.every((point) => Math.abs(point.y - curve.start.y) < 0.01) && Math.abs(curve.end.x - curve.start.x) > 1) return [{ axis: "across", at: curve.start.y }]
    if (points.every((point) => Math.abs(point.x - curve.start.x) < 0.01) && Math.abs(curve.end.y - curve.start.y) > 1) return [{ axis: "down", at: curve.start.x }]
    return []
  })

/**
 * Where a line of the fork runs through the turn: down the right side past the first row, across under it, and
 * down the left side to the second row, each as the x or height it runs at.
 */
const turnOf = (scene: Scene, to: string, from = "fork") => {
  const edge = scene.edges.find((item) => item.from === from && item.to === to)
  if (edge === undefined) throw new Error(`no line to ${to}`)
  const fork = boxOf(scene, "fork")
  const first = boxOf(scene, "a")
  const second = boxOf(scene, "yes")
  const pieces = piecesOf(edge.curves)
  const at = (axis: Piece["axis"], isIn: (at: number) => boolean): ReadonlyArray<number> =>
    [...new Set(pieces.filter((piece) => piece.axis === axis && isIn(piece.at)).map((piece) => Math.round(piece.at * 10) / 10))]
  return {
    out: at("down", (x) => x > fork.x + fork.width),
    under: at("across", (y) => y > first.y + first.height && y < second.y),
    back: at("down", (x) => x < second.x)
  }
}

describe("a fork at the end of a wrapped row", () => {
  it.each(["curved", "square"] as const)("wraps after the fork, both ways on the second row (%s)", (lines) => {
    const scene = sceneOf(lines)
    expect(scene.rows).toBe(2)
    const fork = boxOf(scene, "fork")
    expect(boxOf(scene, "a").y).toBe(fork.y)
    expect(boxOf(scene, "yes").y).toBeGreaterThan(fork.y + fork.height)
    expect(boxOf(scene, "no").y).toBeGreaterThan(fork.y + fork.height)
    const yes = turnOf(scene, "yes")
    expect([yes.out.length, yes.under.length, yes.back.length]).toEqual([1, 1, 1])
  })

  // Before the fix the two ways turned TRACK.gap (8 pixels) apart: square, out at x 508 and 500, under at y 108
  // and 100, back at x 32 and 24; curved, the same, after leaving the fork's side at two ports.
  it.each(["curved", "square"] as const)("runs both ways through the turn as one line, which splits on the second row (%s)", (lines) => {
    const scene = sceneOf(lines)
    expect(turnOf(scene, "no")).toEqual(turnOf(scene, "yes"))
    const yes = scene.edges.find((edge) => edge.to === "yes")?.curves[0]?.start
    const no = scene.edges.find((edge) => edge.to === "no")?.curves[0]?.start
    expect(no).toEqual(yes)
  })

  it.each(["curved", "square"] as const)("parts the two ways on the second row, each to its own box (%s)", (lines) => {
    const scene = sceneOf(lines)
    const end = (to: string) => scene.edges.find((edge) => edge.to === to)?.curves.at(-1)?.end
    expect(end("yes")?.y).toBeCloseTo(boxOf(scene, "yes").y + boxOf(scene, "yes").height / 2, 0)
    expect(end("no")?.y).toBeCloseTo(boxOf(scene, "no").y + boxOf(scene, "no").height / 2, 0)
  })

  // The turn's last corner meets the box 14 pixels past the line it comes down, TRACK.end, and the arrow is 8
  // long. Curved, that corner took 7 of them, so the line ended at x 31 and the cut for the arrow sent it back
  // to 30; square, its 8-pixel tail was cut to nothing, its controls still reaching 5 pixels on. Either way the
  // line ran on under the arrow and turned back: the hook at the arrowhead.
  it.each(["curved", "square"] as const)("stops each line at its arrow's base, never turning back under it (%s)", (lines) => {
    const scene = sceneOf(lines)
    scene.edges.forEach((edge) => {
      const [tip, left, right] = edge.arrows[0] ?? []
      if (tip === undefined || left === undefined || right === undefined) throw new Error(`no arrow on ${edge.from} to ${edge.to}`)
      const base = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 }
      const way = { x: (tip.x - base.x) / 8, y: (tip.y - base.y) / 8 }
      const along = edge.curves.slice(-2).flatMap((curve) =>
        Array.from({ length: 33 }, (_, step) => {
          const t = step / 32
          const u = 1 - t
          const x = u * u * u * curve.start.x + 3 * u * u * t * curve.c1.x + 3 * u * t * t * curve.c2.x + t * t * t * curve.end.x
          const y = u * u * u * curve.start.y + 3 * u * u * t * curve.c1.y + 3 * u * t * t * curve.c2.y + t * t * t * curve.end.y
          return (x - base.x) * way.x + (y - base.y) * way.y
        })
      )
      along.slice(1).forEach((at, index) => expect(at).toBeGreaterThanOrEqual((along[index] ?? 0) - 0.01))
      expect(along.at(-1)).toBeCloseTo(0, 1)
    })
  })

  it.each(["curved", "square"] as const)("keeps a line back to the fork on a turn of its own, since its arrow is at the fork (%s)", (lines) => {
    const scene = sceneOf(lines, true)
    expect(turnOf(scene, "no")).toEqual(turnOf(scene, "yes"))
    expect(scene.rows).toBe(2)
    const backward = turnOf(scene, "fork", "no")
    expect(backward.out).toHaveLength(1)
    expect(backward.out).not.toEqual(turnOf(scene, "yes").out)
  })
})
