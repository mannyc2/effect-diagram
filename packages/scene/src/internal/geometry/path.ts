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
import type { Point } from "../scene/sceneTypes.ts"
import { applyXY, invertOver, mapFlat, similarity, times, translation } from "./affine.ts"
import { lineTo } from "./cubic.ts"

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

/** The command each short one stands for: a line along one axis, and a curve that leaves its first handle out. */
const PLAIN: Readonly<Record<string, string>> = { H: "L", V: "L", S: "C", T: "Q" }

const ORIGIN: Point = { x: 0, y: 0 }

/** The handle a smooth curve mirrors, and the command it is of: only one right after it, of the same kind, does. */
interface Handle extends Point {
  readonly of: string
}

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

/** A command's numbers as its plain one takes them: with the axis a line keeps, or the handle a curve left out. */
const filled = (
  name: string,
  at: ReadonlyArray<number>,
  here: Point,
  handle: Handle | undefined
): ReadonlyArray<number> => {
  if (name === "H") return [...at, here.y]
  if (name === "V") return [here.x, ...at]
  if (name !== "S" && name !== "T") return at
  if (handle === undefined || handle.of !== PLAIN[name]) return [here.x, here.y, ...at]
  return [2 * here.x - handle.x, 2 * here.y - handle.y, ...at]
}

/** Appends a quadratic curve to a flat chain as the cubic it equals: each handle two thirds of the way from its end. */
const quadTo = (out: Array<number>, [qx = 0, qy = 0, x = 0, y = 0]: ReadonlyArray<number>): void => {
  const px = out[out.length - 2] ?? x
  const py = out[out.length - 1] ?? y
  out.push(px + ((qx - px) * 2) / 3, py + ((qy - py) * 2) / 3, x + ((qx - x) * 2) / 3, y + ((qy - y) * 2) / 3, x, y)
}

/** A way round a circle from one angle to another, as unit cubics: one for each quarter turn. */
const around = (from: number, by: number): ReadonlyArray<number> => {
  const quarters = Math.max(1, Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-6))
  const h = (4 / 3) * Math.tan(by / quarters / 4)
  return Array.flatMap(Array.makeBy(quarters, (i) => from + (by * i) / quarters), (p) => {
    const q = p + by / quarters
    const start = [Math.cos(p) - h * Math.sin(p), Math.sin(p) + h * Math.cos(p)]
    return [...start, Math.cos(q) + h * Math.sin(q), Math.sin(q) - h * Math.cos(q), Math.cos(q), Math.sin(q)]
  })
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
  const ellipse = times(similarity(turn, 1), [Math.abs(rx), 0, 0, Math.abs(ry), 0, 0])
  const back = invertOver(ellipse, 0)
  // The start from the middle between the ends, where the ellipse is a circle of radius 1; the end is opposite.
  const u = applyXY(back, (px - x) / 2, (py - y) / 2)
  const far = Math.hypot(u.x, u.y)
  if (back === undefined || !Number.isFinite(far)) return lineTo(out, x, y)
  const grown = Math.max(1, far)
  // How far aside of that middle the centre is, for the way the two flags choose.
  const aside = far < 1 ? Math.sqrt(1 - far * far) / ((large === 0) === (sweep === 0) ? -far : far) : 0
  const from = Math.atan2(u.y + aside * u.x, u.x - aside * u.y)
  const by = Math.atan2(aside * u.x - u.y, -u.x - aside * u.y) - from
  const wrong = sweep === 0 ? by > 0 : by < 0
  const circle = times(translation((px + x) / 2, (py + y) / 2), ellipse)
  const points = mapFlat(
    times(circle, [grown, 0, 0, grown, aside * u.y, -aside * u.x]),
    around(from, wrong ? by - 2 * Math.PI * Math.sign(by) : by)
  )
  // It ends on the point it was given, so what closes there closes exactly.
  out.push(...points.slice(0, -2), x, y)
}

/** Appends a plain command to a flat chain, its numbers those of `filled`. */
const draw = (out: Array<number>, name: string, at: ReadonlyArray<number>): void => {
  if (name === "C") out.push(...at)
  else if (name === "Q") quadTo(out, at)
  else if (name === "A") arcTo(out, at)
  else lineTo(out, at[0] ?? 0, at[1] ?? 0)
}

/** The handle a curve leaves for a smooth one after it: a cubic's second, a quadratic's one control point. */
const handleOf = (name: string, at: ReadonlyArray<number>): Handle | undefined => {
  const k = name === "C" ? 2 : 0
  return name === "C" || name === "Q" ? { of: name, x: at[k] ?? 0, y: at[k + 1] ?? 0 } : undefined
}

/** Reads one path: the subpaths it draws, an open one kept only when it has a segment. */
const read = (d: string): ReadonlyArray<SubPath> => {
  const closes = !String.startsWith(d, "!")
  const out: Array<SubPath> = []
  let cur: Array<number> = []
  let start = ORIGIN
  let here = start
  let handle: Handle | undefined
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
      const from = letter === name ? ORIGIN : here
      const given = Array.map(axes, (axis, k) => (numbers[i + k] ?? 0) + (axis === "none" ? 0 : from[axis]))
      const at = filled(name, given, here, handle)
      const to = { x: at.at(-2) ?? 0, y: at.at(-1) ?? 0 }
      if (name === "M" && i === 0) {
        end()
        cur = [to.x, to.y]
        start = to
      } else {
        // A segment drawn where the last subpath closed starts a new one there; pairs after a move are lines.
        if (cur.length === 0) cur = [here.x, here.y]
        draw(cur, plain, at)
      }
      handle = handleOf(plain, at)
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
