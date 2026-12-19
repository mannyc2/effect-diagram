/**
 * COBYLA's subproblem (`cobyla.ts`): the step `d`, no longer than a trust radius, that makes a linear objective least
 * within linear constraints `a·d <= b`; where no such step meets them all, one that leaves the largest excess as small
 * as the radius allows, and of those the least of the objective (Powell 1994, §2's two stages). Both stages are active
 * sets over the constraints' slopes, held as an orthonormal basis: a drag solves for a number or a few, so each factor
 * is made afresh. Plain, and all in native loops: a solve runs inside a pointer sample.
 */
import * as Array from "effect/Array"

export type Vector = ReadonlyArray<number>

/** The linearised constraints, each `slope·d <= bound`: the slope a unit vector, `per` what one unit of excess is of it. */
interface Rows {
  readonly slopes: ReadonlyArray<Vector>
  readonly bounds: ReadonlyArray<number>
  readonly per: ReadonlyArray<number>
}

/** A step, and the constraints it is held by (indices into the rows). */
interface Held {
  readonly d: Array<number>
  readonly by: Array<number>
}

export const dot = (a: Vector, b: Vector): number => {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += (a[i] ?? 0) * (b[i] ?? 0)
  return sum
}

/** `a + s·b`. */
export const plus = (a: Vector, b: Vector, s: number): Array<number> => {
  const out: Array<number> = []
  for (let i = 0; i < a.length; i++) out.push((a[i] ?? 0) + s * (b[i] ?? 0))
  return out
}

export const lengthOf = (a: Vector): number => Math.sqrt(dot(a, a))

const zeros = (n: number): Array<number> => {
  const out: Array<number> = []
  for (let i = 0; i < n; i++) out.push(0)
  return out
}

/** Slopes held, as an orthonormal basis `q` and what each is of it, `r` (upper triangular, a column a slope). */
interface Factor {
  readonly q: Array<Array<number>>
  readonly r: Array<Array<number>>
}

const factorOf = (rows: Rows, by: ReadonlyArray<number>): Factor => {
  const q: Array<Array<number>> = []
  const r: Array<Array<number>> = []
  for (const i of by) {
    let w = rows.slopes[i] ?? []
    const column: Array<number> = []
    for (const u of q) {
      const along = dot(w, u)
      column.push(along)
      w = plus(w, u, -along)
    }
    const size = lengthOf(w)
    column.push(size)
    q.push(plus(zeros(w.length), w, 1 / size))
    r.push(column)
  }
  return { q, r }
}

/** What of `v` the slopes held span. */
const within = (f: Factor, v: Vector): Array<number> => {
  let out = zeros(v.length)
  for (const u of f.q) out = plus(out, u, dot(v, u))
  return out
}

/** `v`'s part in the slopes held, as so much of each. */
const shares = (f: Factor, v: Vector): Array<number> => {
  const out = zeros(f.q.length)
  for (let i = f.q.length - 1; i >= 0; i--) {
    let left = dot(v, f.q[i] ?? [])
    for (let j = i + 1; j < f.q.length; j++) left -= (f.r[j]?.[i] ?? 0) * (out[j] ?? 0)
    out[i] = left / (f.r[i]?.[i] ?? 1)
  }
  return out
}

/** How far a step goes past a row, let go past it by `slack`. */
const past = (rows: Rows, i: number, d: Vector, slack: number): number =>
  dot(rows.slopes[i] ?? [], d) - (rows.bounds[i] ?? 0) - slack * (rows.per[i] ?? 0)

/** The row a step goes furthest past, by more than rounding. */
const furthest = (rows: Rows, d: Vector, slack: number, eps: number): number => {
  let worst = -1
  let most = eps
  for (let i = 0; i < rows.slopes.length; i++) {
    const by = past(rows, i, d, slack)
    if (by <= most) continue
    worst = i
    most = by
  }
  return worst
}

/** A row taken on (`enter`): the step moves onto it, a row held let go where its pull runs out first. */
const enter = (rows: Rows, held: Held, pulls: Array<number>, p: number, slack: number): Array<number> | undefined => {
  const slope = rows.slopes[p] ?? []
  let d = held.d
  let pull = 0
  for (let k = 0; k <= rows.slopes.length; k++) {
    const f = factorOf(rows, held.by)
    const free = plus(slope, within(f, slope), -1)
    const room = dot(free, free)
    const of = shares(f, slope)
    const full = room > 1e-12 ? past(rows, p, d, slack) / room : Infinity
    let gone = -1
    let step = full
    for (let j = 0; j < of.length; j++) {
      const at = (of[j] ?? 0) > 1e-12 ? (pulls[j] ?? 0) / (of[j] ?? 1) : Infinity
      if (at >= step) continue
      gone = j
      step = at
    }
    if (step === Infinity) return undefined
    if (room > 1e-12) d = plus(d, free, -step)
    for (let j = 0; j < of.length; j++) pulls[j] = (pulls[j] ?? 0) - step * (of[j] ?? 0)
    pull += step
    if (gone < 0) {
      held.by.push(p)
      pulls.push(pull)
      return d
    }
    held.by.splice(gone, 1)
    pulls.splice(gone, 1)
  }
  return undefined
}

/**
 * The shortest step within every row, each let go past by `slack`, where it is no longer than `radius` (Goldfarb and
 * Idnani's dual active set: from no step, the row gone furthest past taken on in turn, the step only growing).
 */
const shortest = (rows: Rows, n: number, radius: number, slack: number): Held | undefined => {
  const pulls: Array<number> = []
  let held: Held = { d: zeros(n), by: [] }
  const eps = 1e-12 * (1 + radius)
  for (let k = 0; k < 8 * (rows.slopes.length + 1); k++) {
    const p = furthest(rows, held.d, slack, eps)
    if (p < 0) return held
    const d = enter(rows, held, pulls, p, slack)
    if (d === undefined || lengthOf(d) > radius) return undefined
    held = { d, by: held.by }
  }
  return undefined
}

/** The row a move `s` from `d` meets first, and how much of the move gets there: none where it meets none. */
const blocking = (rows: Rows, held: Held, s: Vector, slack: number): readonly [number, number] => {
  let row = -1
  let part = 1
  for (let i = 0; i < rows.slopes.length; i++) {
    const toward = held.by.includes(i) ? 0 : dot(rows.slopes[i] ?? [], s)
    if (toward <= 1e-12 * lengthOf(s)) continue
    const at = Math.max(0, -past(rows, i, held.d, slack)) / toward
    if (at >= part) continue
    row = i
    part = at
  }
  return [row, part]
}

/** The row held that pulls the wrong way most, its share of the gradient `g` positive: none where all hold. */
const lettingGo = (f: Factor, g: Vector): number => {
  let row = -1
  let most = 1e-10 * lengthOf(g)
  const of = shares(f, g)
  for (let j = 0; j < of.length; j++) {
    const share = of[j] ?? 0
    if (share <= most) continue
    row = j
    most = share
  }
  return row
}

/**
 * The second stage: from a step within the rows, the one that makes `g·d` least within them and the radius. Along the
 * rows held it goes to the ball's edge, or to the row it meets first, held too; there a row that pulls the wrong way is
 * let go.
 */
const descend = (rows: Rows, g: Vector, radius: number, slack: number, from: Held): Array<number> => {
  let held = from
  const steep = lengthOf(g)
  for (let k = 0; k < 8 * (rows.slopes.length + g.length + 1); k++) {
    const f = factorOf(rows, held.by)
    const free = plus(g, within(f, g), -1)
    const size = lengthOf(free)
    let pull: Vector = g
    if (size > 1e-10 * steep) {
      const centre = within(f, held.d)
      const reach = Math.sqrt(Math.max(0, radius * radius - dot(centre, centre)))
      const to = plus(centre, free, -reach / size)
      const s = plus(to, held.d, -1)
      const [row, part] = blocking(rows, held, s, slack)
      if (row >= 0) {
        held = { d: plus(held.d, s, part), by: [...held.by, row] }
        continue
      }
      held = { d: to, by: held.by }
      if (reach <= 1e-12 * radius) return held.d
      // At the ball's edge its own pull takes the free part of the gradient: what is left, the rows held take.
      pull = plus(g, to, size / reach)
    }
    const gone = lettingGo(f, pull)
    if (gone < 0) return held.d
    held = { d: held.d, by: Array.filter(held.by, (_, j) => j !== gone) }
  }
  return held.d
}

/**
 * The step within `radius` that makes `objective·d` least where every `slopes[i]·d <= bounds[i]`, or, where none meets
 * them all, of those that leave the largest excess least. A constraint with no slope moves nothing and is left out.
 */
export const trustStep = (
  objective: Vector,
  slopes: ReadonlyArray<Vector>,
  bounds: ReadonlyArray<number>,
  radius: number
): Array<number> => {
  const n = objective.length
  const unit: Array<Vector> = []
  const limits: Array<number> = []
  const per: Array<number> = []
  let excess = 0
  for (let i = 0; i < slopes.length; i++) {
    const a = slopes[i] ?? []
    const size = lengthOf(a)
    if (!(size > 1e-14)) continue
    unit.push(plus(zeros(n), a, 1 / size))
    limits.push((bounds[i] ?? 0) / size)
    per.push(1 / size)
    excess = Math.max(excess, -(bounds[i] ?? 0))
  }
  const rows: Rows = { slopes: unit, bounds: limits, per }
  if (excess === 0) return descend(rows, objective, radius, 0, { d: zeros(n), by: [] })
  const met = shortest(rows, n, radius, 0)
  if (met !== undefined) return descend(rows, objective, radius, 0, met)
  // The least excess the radius allows, to a thousandth of it, by halves: let go past by all of it, no step is needed.
  let least: Held = { d: zeros(n), by: [] }
  let lo = 0
  let hi = excess
  for (let k = 0; k < 10; k++) {
    const slack = (lo + hi) / 2
    const found = shortest(rows, n, radius, slack)
    if (found === undefined) {
      lo = slack
      continue
    }
    least = found
    hi = slack
  }
  return descend(rows, objective, radius, hi, least)
}
