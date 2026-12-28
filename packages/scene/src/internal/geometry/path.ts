/**
 * SVG path data read as subpaths of flat cubic chains, the form shapes and line ends are drawn in: every command SVG
 * has, absolute or relative (lower case), its numbers repeating it. A quadratic curve becomes the cubic it equals, and
 * an arc a cubic for each quarter turn. A leading `!` marks data stroked and never filled: its closed subpaths come
 * back open. What was read is kept, the most recently used 256 paths of it, so a look's shapes are read once while an
 * author's stream of paths cannot grow the cache without bound. No Effect and no Schema.
 */
import * as Array from "effect/Array"
import { identity } from "effect/Function"
import * as String from "effect/String"
import { recent } from "../scene/recent.ts"
import { lineTo } from "./cubic.ts"
import { rad } from "./vec.ts"

/** One subpath: its flat cubic points (a start, then six a segment), and whether it closes. */
export interface SubPath {
  readonly points: ReadonlyArray<number>
  readonly closed: boolean
}

/** A command's letter and what follows it, up to the next. */
const COMMAND = /([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi
/** One of an arc's two flags: a digit, which may stand against what follows it (`013` there is 0, 1 and 3). */
const FLAG = /\d/g

/** The axis of each number a command takes; an arc's radii, turn and flags have none. */
const AXES: Readonly<Record<string, ReadonlyArray<"x" | "y" | "none">>> = {
  M: ["x", "y"],
  L: ["x", "y"],
  H: ["x"],
  V: ["y"],
  C: ["x", "y", "x", "y", "x", "y"],
  S: ["x", "y", "x", "y"],
  Q: ["x", "y", "x", "y"],
  T: ["x", "y"],
  A: ["none", "none", "none", "none", "none", "x", "y"]
}

/** The command a smooth curve is short for: it leaves out its first handle. */
const PLAIN: Readonly<Record<string, string>> = { S: "C", T: "Q" }

/** The numbers after a command's letter. */
const numbersOf = (name: string, said: string): ReadonlyArray<number> => {
  const out: Array<number> = []
  for (let at = 0;;) {
    const k = out.length % 7
    const next = name === "A" && (k === 3 || k === 4) ? FLAG : NUMBER
    next.lastIndex = at
    const found = next.exec(said)
    if (found === null) return out
    out.push(Number(found[0]))
    at = next.lastIndex
  }
}

/**
 * Appends an arc to a flat chain as SVG draws one (SVG 2, B.2): of the ellipse with these radii, turned by `turn`
 * degrees, through the chain's end and `(x, y)`, the radii grown when they are too short to reach. Without a radius it
 * is a straight line, and from a point to itself nothing.
 */
const arcTo = (
  out: Array<number>,
  [rx = 0, ry = 0, turn = 0, large = 0, sweep = 0, x = 0, y = 0]: ReadonlyArray<number>
): void => {
  const px = out[out.length - 2] ?? x
  const py = out[out.length - 1] ?? y
  if (px === x && py === y) return
  const cos = Math.cos(rad(turn))
  const sin = Math.sin(rad(turn))
  const [mx, my] = [(px - x) / 2, (py - y) / 2]
  // The start as the ellipse's unit circle has it, from the middle between the ends; the end is opposite.
  let ux = (cos * mx + sin * my) / Math.abs(rx)
  let uy = (cos * my - sin * mx) / Math.abs(ry)
  const far = Math.hypot(ux, uy)
  if (!Number.isFinite(far)) return lineTo(out, x, y)
  const grown = Math.max(1, far)
  ux /= grown
  uy /= grown
  const [a, b] = [Math.abs(rx) * grown, Math.abs(ry) * grown]
  // How far aside of the middle the centre is, and on which side.
  const aside = far < 1 ? Math.sqrt(1 - far * far) / ((large !== 0) === (sweep !== 0) ? -far : far) : 0
  const [cx, cy] = [aside * uy, -aside * ux]
  const from = Math.atan2(uy - cy, ux - cx)
  let by = Math.atan2(-uy - cy, -ux - cx) - from
  if (sweep !== 0 && by < 0) by += 2 * Math.PI
  if (sweep === 0 && by > 0) by -= 2 * Math.PI
  const place = (u: number, v: number) => {
    const [ex, ey] = [a * (cx + u), b * (cy + v)]
    out.push(cos * ex - sin * ey + (px + x) / 2, sin * ex + cos * ey + (py + y) / 2)
  }
  const quarters = Math.max(1, Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-6))
  const h = (4 / 3) * Math.tan(by / quarters / 4)
  for (let i = 0; i < quarters; i++) {
    const [p, q] = [from + (by * i) / quarters, from + (by * (i + 1)) / quarters]
    place(Math.cos(p) - h * Math.sin(p), Math.sin(p) + h * Math.cos(p))
    place(Math.cos(q) + h * Math.sin(q), Math.sin(q) - h * Math.cos(q))
    // It ends on the point it was given, so what closes there closes exactly.
    if (i < quarters - 1) place(Math.cos(q), Math.sin(q))
    else out.push(x, y)
  }
}

/** Reads one path: the subpaths it draws, an open one kept only when it has a segment. */
const read = (d: string): ReadonlyArray<SubPath> => {
  const closes = !String.startsWith(d, "!")
  const out: Array<SubPath> = []
  let cur: Array<number> = []
  let start = { x: 0, y: 0, none: 0 }
  let here = start
  /** The handle a smooth curve mirrors, and the command it is for: only right after one of its kind. */
  let handle: { readonly of: string; readonly x: number; readonly y: number } | undefined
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
      handle = undefined
      continue
    }
    const numbers = numbersOf(name, rest)
    const plain = PLAIN[name] ?? name
    // The command again for each set of its numbers; one that is missing is 0.
    for (let i = 0; i === 0 || i < numbers.length; i += axes.length) {
      const from = letter === name ? { x: 0, y: 0, none: 0 } : here
      const at = Array.map(axes, (axis, k) => (numbers[i + k] ?? 0) + from[axis])
      const to = {
        x: name === "V" ? here.x : at.at(-2) ?? at[0] ?? 0,
        y: name === "H" ? here.y : at.at(-1) ?? 0,
        none: 0
      }
      const mirrored = handle?.of === plain ? [2 * here.x - handle.x, 2 * here.y - handle.y] : [here.x, here.y]
      const [ax = 0, ay = 0, bx = 0, by = 0] = plain === name ? at : [...mirrored, ...at]
      handle = plain === "C" ? { of: plain, x: bx, y: by } : plain === "Q" ? { of: plain, x: ax, y: ay } : undefined
      if (name === "M" && i === 0) {
        end()
        cur = [to.x, to.y]
        start = to
      } else {
        // A segment drawn where the last subpath closed starts a new one there; pairs after a move are lines.
        if (cur.length === 0) cur = [here.x, here.y]
        if (plain === "C") cur.push(ax, ay, bx, by, to.x, to.y)
        else if (plain === "Q") {
          // The same curve as a cubic: each handle two thirds of the way from its end to the one control point.
          cur.push(here.x + ((ax - here.x) * 2) / 3, here.y + ((ay - here.y) * 2) / 3)
          cur.push(to.x + ((ax - to.x) * 2) / 3, to.y + ((ay - to.y) * 2) / 3, to.x, to.y)
        } else if (plain === "A") arcTo(cur, at)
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
