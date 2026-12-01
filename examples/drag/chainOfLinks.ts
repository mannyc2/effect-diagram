import { Optic } from "effect"
import { Mark } from "../../src/index.ts"
import { Drag } from "../../src/drag/index.ts"
import type { Example } from "./Example.ts"

// Dragology's chain of links: ten dots joined by links of one length. A dot drags anywhere, and the dots either
// side of it are pulled after it, each to a link's length from the one before. The drag chains, so each step
// starts from the chain the last one left, with no motion between: without that every step would pull the chain
// from where it lay at the press. Only the original's "Normal" mode.

export type Dot = Readonly<{ x: number; y: number }>

export type State = Readonly<{ dots: ReadonlyArray<Dot> }>

const NUM_DOTS = 10
/** The length of every link. */
export const LINK_LENGTH = 40
const DOT_RADIUS = 8

const makeInitialState = (): State => {
  const totalWidth = (NUM_DOTS - 1) * LINK_LENGTH
  const startX = 300 - totalWidth / 2
  return { dots: Array.from({ length: NUM_DOTS }, (_, index) => ({ x: startX + index * LINK_LENGTH, y: 200 })) }
}

const pull = (anchor: Dot, current: Dot, side: -1 | 1): Dot => {
  const dx = current.x - anchor.x
  const dy = current.y - anchor.y
  const length = Math.hypot(dx, dy)
  if (length < 0.001) return { x: anchor.x + side * LINK_LENGTH, y: anchor.y }
  return { x: anchor.x + (dx * LINK_LENGTH) / length, y: anchor.y + (dy * LINK_LENGTH) / length }
}

/**
 * Each dot out from the one dragged put a link's length from its neighbour, along the way it lies from it now. The
 * original's `enforceSequential`: greedy, so it doesn't look ahead to the dots further along.
 */
export const enforceSequential = (state: State, dragged: number): State => {
  const dots = [...state.dots]
  for (let index = dragged - 1; index >= 0; index--) {
    const anchor = dots[index + 1]
    const current = dots[index]
    if (anchor !== undefined && current !== undefined) dots[index] = pull(anchor, current, -1)
  }
  for (let index = dragged + 1; index < dots.length; index++) {
    const anchor = dots[index - 1]
    const current = dots[index]
    if (anchor !== undefined && current !== undefined) dots[index] = pull(anchor, current, 1)
  }
  return { ...state, dots }
}

/** The id of a dot's mark. */
export const dotId = (index: number): string => `dot-${index}`

export const draw = (state: State): Mark.Picture => {
  const links = state.dots.flatMap((dot, index): ReadonlyArray<Mark.Mark> => {
    const previous = state.dots[index - 1]
    if (previous === undefined) return []
    return [{ id: `link-${index}`, role: "link", of: ["dots", index], shape: Mark.Path.line([previous, dot]), stroke: "line", strokeWidth: 2.5 }]
  })
  const dots = state.dots.map((dot, index): Mark.Mark => ({
    id: dotId(index),
    role: "dot",
    of: ["dots", index],
    shape: { type: "ellipse", cx: dot.x, cy: dot.y, rx: DOT_RADIUS, ry: DOT_RADIUS },
    fill: "muted",
    stroke: "line",
    strokeWidth: 1.5,
    press: true
  }))
  return { title: "A chain of links", width: 600, height: 400, marks: [...links, ...dots] }
}

export const drag = (state: State, part: string): Drag.Spec<State> | undefined => {
  const index = state.dots.findIndex((_, at) => dotId(at) === part)
  if (index === -1) return undefined
  const dot = Optic.id<State>().key("dots").at(index)
  return Drag.vary(state, [dot.key("x"), dot.key("y")]).pipe(
    Drag.during((s: State) => enforceSequential(s, index)),
    Drag.chaining({ transition: false })
  )
}

export const example: Example<State> = {
  id: "chain-of-links",
  title: "Chain of links",
  says: "Drag any dot: the dots either side follow it, each a link's length from the next, and the chain keeps the shape it's pulled into.",
  uses: ["Vary", "During", "Chaining"],
  initial: makeInitialState(),
  draw,
  drag,
  // Every link its one length, to a thousandth of a pixel.
  check: (state) =>
    state.dots.every((dot, index) => {
      const previous = state.dots[index - 1]
      return Number.isFinite(dot.x) && Number.isFinite(dot.y)
        && (previous === undefined || Math.abs(Math.hypot(dot.x - previous.x, dot.y - previous.y) - LINK_LENGTH) < 1e-3)
    })
}
