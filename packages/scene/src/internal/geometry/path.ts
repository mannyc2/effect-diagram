/**
 * SVG path data read as subpaths of flat cubic chains, the form shapes and line ends are drawn in: `M`, `L`, `H`, `V`,
 * `C` and `Z`, absolute or relative (lower case), their numbers repeating the command before them. A leading `!` marks
 * data stroked and never filled: its closed subpaths come back open. What was read is kept, the most recently used
 * 256 paths of it, so a look's shapes are read once while an author's stream of paths cannot grow the cache
 * without bound. No Effect and no Schema.
 */
import * as Array from "effect/Array"
import { identity } from "effect/Function"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { recent } from "../scene/recent.ts"
import { lineTo } from "./cubic.ts"

/** One subpath: its flat cubic points (a start, then six a segment), and whether it closes. */
export interface SubPath {
  readonly points: ReadonlyArray<number>
  readonly closed: boolean
}

/** A command's letter and what follows it, up to the next. */
const COMMAND = /([MLHVCZ])([^MLHVCZ]*)/gi
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi

/** The axis of each number a command takes. */
const AXES: Readonly<Record<string, ReadonlyArray<"x" | "y">>> = {
  M: ["x", "y"],
  L: ["x", "y"],
  H: ["x"],
  V: ["y"],
  C: ["x", "y", "x", "y", "x", "y"]
}

/** Reads one path: the subpaths it draws, an open one kept only when it has a segment. */
const read = (d: string): ReadonlyArray<SubPath> => {
  const closes = !String.startsWith(d, "!")
  const out: Array<SubPath> = []
  let cur: Array<number> = []
  let start = { x: 0, y: 0 }
  let here = start
  const end = () => {
    if (cur.length > 2) out.push({ points: cur, closed: false })
    cur = []
  }
  for (const [, letter = "", rest = ""] of String.matchAll(d, COMMAND)) {
    const name = String.toUpperCase(letter)
    const axes = AXES[name]
    if (axes === undefined) {
      if (cur.length > 0) {
        if (here.x !== start.x || here.y !== start.y) lineTo(cur, start.x, start.y)
        out.push({ points: cur, closed: closes })
      }
      cur = []
      here = start
      continue
    }
    const numbers = Array.map(Option.getOrElse(String.match(rest, NUMBER), () => []), Number)
    // The command again for each set of its numbers; one that is missing is 0.
    for (let i = 0; i === 0 || i < numbers.length; i += axes.length) {
      const from = letter === name ? { x: 0, y: 0 } : here
      const at = Array.map(axes, (axis, k) => (numbers[i + k] ?? 0) + from[axis])
      const to = { x: name === "V" ? here.x : at.at(-2) ?? at[0] ?? 0, y: name === "H" ? here.y : at.at(-1) ?? 0 }
      if (name === "M" && i === 0) {
        end()
        cur = [to.x, to.y]
        start = to
      } else {
        // A segment drawn where the last subpath closed starts a new one there; pairs after a move are lines.
        if (cur.length === 0) cur = [here.x, here.y]
        if (name === "C") cur.push(...at)
        else lineTo(cur, to.x, to.y)
      }
      here = to
    }
  }
  end()
  return out
}

/**
 * SVG path data as subpaths of flat cubics (see the module's note), kept for the next read of the same data: the
 * subpaths returned are shared, so read them, never change them.
 */
export const parsePath: (d: string) => ReadonlyArray<SubPath> = /*#__PURE__*/ recent(256, identity, read)
