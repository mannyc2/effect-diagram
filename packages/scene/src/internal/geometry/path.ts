/**
 * SVG path data read as subpaths of flat cubic chains, the form shapes and line ends are drawn in: `M`, `L`, `H`, `V`,
 * `C` and `Z`, absolute or relative (lower case), their numbers repeating the command before them. A leading `!` marks
 * data stroked and never filled: its closed subpaths come back open. What was read is kept, the most recently used
 * `LIMIT` paths of it, so a look's shapes are read once while an author's stream of paths cannot grow the cache
 * without bound. No Effect and no Schema.
 */
import * as Option from "effect/Option"
import * as String from "effect/String"
import { lineTo } from "./cubic.ts"

/** One subpath: its flat cubic points (a start, then six a segment), and whether it closes. */
export interface SubPath {
  readonly points: ReadonlyArray<number>
  readonly closed: boolean
}

const TOKEN = /[MLHVCZ]|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi
const COMMAND = /^[MLHVCZ]$/i

/** How many numbers each command takes. */
const ARITY: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, C: 6, Z: 0 }

/** Reads one path: the subpaths it draws, an open one kept only when it has a segment. */
const read = (d: string): ReadonlyArray<SubPath> => {
  const tokens = Option.getOrElse(String.match(d, TOKEN), () => [])
  const closes = !String.startsWith(d, "!")
  const out: Array<SubPath> = []
  let cur: Array<number> = []
  let startX = 0
  let startY = 0
  let x = 0
  let y = 0
  let cmd = ""
  let i = 0
  const num = (): number => {
    const t = tokens[i]
    if (t === undefined || COMMAND.test(t)) return 0
    i++
    return Number(t)
  }
  const flush = () => {
    if (cur.length > 2) out.push({ points: cur, closed: false })
    cur = []
  }
  // A segment drawn where the last subpath closed starts a new one there.
  const from = () => {
    if (cur.length === 0) cur = [x, y]
  }
  while (i < tokens.length) {
    const t = tokens[i] ?? ""
    if (COMMAND.test(t)) {
      cmd = t
      i++
    } else if (cmd === "" || ARITY[String.toUpperCase(cmd)] === 0) {
      // A number no command takes.
      i++
      continue
    }
    const upper = String.toUpperCase(cmd)
    const rel = cmd !== upper
    // A coordinate read, relative ones from the current point.
    const nx = (): number => (rel ? num() + x : num())
    const ny = (): number => (rel ? num() + y : num())
    switch (upper) {
      case "M": {
        flush()
        x = nx()
        y = ny()
        startX = x
        startY = y
        cur = [x, y]
        // Pairs after a move are lines.
        cmd = rel ? "l" : "L"
        break
      }
      case "L": {
        from()
        x = nx()
        y = ny()
        lineTo(cur, x, y)
        break
      }
      case "H": {
        from()
        x = nx()
        lineTo(cur, x, y)
        break
      }
      case "V": {
        from()
        y = ny()
        lineTo(cur, x, y)
        break
      }
      case "C": {
        from()
        const c = [nx(), ny(), nx(), ny(), nx(), ny()]
        cur.push(...c)
        x = c[4] ?? 0
        y = c[5] ?? 0
        break
      }
      case "Z": {
        if (cur.length > 0) {
          if (cur.at(-2) !== startX || cur.at(-1) !== startY) lineTo(cur, startX, startY)
          out.push({ points: cur, closed: closes })
        }
        cur = []
        x = startX
        y = startY
        break
      }
    }
  }
  flush()
  return out
}

/** How many paths `parsePath` keeps read. */
const LIMIT = 256

const kept = /*#__PURE__*/ new Map<string, ReadonlyArray<SubPath>>()

/**
 * SVG path data as subpaths of flat cubics (see the module's note), kept for the next read of the same data: the
 * subpaths returned are shared, so read them, never change them.
 */
export const parsePath = (d: string): ReadonlyArray<SubPath> => {
  const known = kept.get(d)
  if (known !== undefined) {
    // Used again: the most recent, so the last to go.
    kept.delete(d)
    kept.set(d, known)
    return known
  }
  const made = read(d)
  kept.set(d, made)
  if (kept.size > LIMIT) {
    for (const oldest of kept.keys()) {
      kept.delete(oldest)
      break
    }
  }
  return made
}
