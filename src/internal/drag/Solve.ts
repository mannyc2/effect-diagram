import { Array as List } from "effect"

// The one solver, for a drag and for motion: it moves a few numbers until a list of numbers they give is as near a
// list they should be as they can bring it, each constraint kept at zero or under. A drag's list is the grabbed
// point, two numbers, and what it should be is the pointer; a moment's is each goal's residuals read off the drawing,
// signed pixels, and what they should be is zeros. Either way the gap is the length of the difference: the least
// squares of it. The list comes from a page's draw, which has no formula to invert. So each step finds the list's
// slope in each number, from a try a little way either side of it, and takes the straight line those slopes make as
// true: Gauss and Newton's method, damped by a little on the diagonal, as Levenberg and Marquardt damp it. Where the
// line is true, as it is for a slider's thumb or a box's corner, the first step lands on the answer and the search
// ends there.
//
// Where it isn't, each try of a step is judged. A try is kept only if the list lands near where the line said it
// would, and nearer the target than it was: a dial's hand sent twice round can land nearer by luck, and its angle
// would then be two turns out. A parabola through the squared gap where the step began, its slope there and the
// squared gap where the try landed says how long the step should have been, and that length is tried next. It is
// shorter for a pointer outside a dial's circle, where the line says to go several times too far, and longer for
// one near the hub, where it says a fraction. The next step starts at the length the last one kept. The search
// ends where the line says a step moves the list no further than `near`: it is on the nearest place, or the
// constraints hold it.
//
// Constraints are kept by moving each try back inside them. Where that leaves the step to the target going
// nowhere, each number's own move toward the target is tried in its place: the damping's other end, where it is so
// large that each number moves alone. Along a limit there can be a nearer place further on.
//
// A number's own size says how far to try it for its slope, and a number under 1 is tried as 1 would be. So a
// number may be in pixels, degrees or milliseconds. Three things are beyond this solver:
//
// - A number in a unit where a thousandth is a long way, whose point doesn't move in a straight line. An angle in
//   millionths of a degree is tried a thousand degrees either side, which says nothing of a circle.
// - A dial's hand that points straight away from the pointer. Neither way round is nearer, and it stays.
// - A draw rounded to a tenth of a pixel, with the target well off the path its point moves on. Rounding hides
//   the slope a short try would show, and a dial's hand can stop some degrees short of facing a pointer that is
//   off its circle. The drag examples, the only draws a vary moves today, are exact.
//
// A list is a point with as many numbers as it has: each sum below runs over its numbers in order, so a list of two
// is worked out exactly as a point's x and y are.

/** A list of numbers: a point's x and y, or a moment's residuals. */
export type Vector = ReadonlyArray<number>

export type Problem = Readonly<{
  /** The list these numbers give, or undefined where they give none, as a drawing with nothing grabbed. */
  at: (params: ReadonlyArray<number>) => Vector | undefined
  /** The list they should give, as long as `at`'s. */
  target: Vector
  /** Each number this returns is kept at zero or under. */
  constraints?: ((params: ReadonlyArray<number>) => ReadonlyArray<number>) | undefined
}>

export type Options = Readonly<{
  /** The most steps, each a slope and a few tries. */
  steps?: number | undefined
  /** How near the target counts as on it, in pixels. */
  near?: number | undefined
  /**
   * Whether a try is kept only where it lands near where the line said it would: true by default, as a drag of a
   * dial needs. A moment's goals are read off parts that touch, bite and bend, where the line is true only nearby, and
   * keep any try that lands nearer, as Seek's search did.
   */
  strict?: boolean | undefined
  /** The most other lengths a number is tried at for its slope, where its two tries disagree: five by default. */
  nudges?: number | undefined
}>

export type Answer = Readonly<{
  params: ReadonlyArray<number>
  point: Vector | undefined
  /** The list's distance from the target, or Infinity where the numbers give none. */
  gap: number
  /** How many times `at` was called. */
  tries: number
}>

const STEPS = 16
const NEAR = 0.01
/** How far a number is first tried for its slope: this much of its own size, or this much where it is under 1. */
const NUDGE = 1e-3
/** How much of a slope the rates of its two tries may differ by. */
const AGREE = 0.1
/** How long the try behind is beside the one ahead: far from any ratio of two small whole numbers. */
const SHORTER = (Math.sqrt(5) - 1) / 2
/** The most other lengths a number is tried at for its slope. */
const NUDGES = 5
/** The most tries of one step. */
const TRIES = 6
/** How far from where exact numbers put it a try can land, when it and the place it left are each rounded to a tenth of a pixel. */
const ROUNDED = 0.15
/** How far over zero a constraint may be and count as kept: a number kept under a bound may end this far past it. */
export const FEASIBLE = 1e-9
const PROJECTIONS = 12
/** A cell this small beside the largest of its row is rounding, and stands for zero. */
const ROUNDING = 1e-13
/** What each number's own pull is raised by, so that numbers that move the point the same way share the move between them. */
const SHARED = 1e-12

const distance = (a: Vector, b: Vector): number => Math.hypot(...List.zipWith(a, b, (x, y) => x - y))

/** The sum of two lists' products, pair by pair. */
const dot = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): number => List.zipWith(a, b, (x, y) => x * y).reduce((sum, value) => sum + value, 0)

/**
 * The solution of a small square system by Gaussian elimination, or undefined if singular. The solver gives it only
 * dot products of slopes, where the row in turn has nothing in its column only where no row under it has anything
 * there either, so no other row is taken in its place.
 */
export const linear = (matrix: ReadonlyArray<ReadonlyArray<number>>, vector: ReadonlyArray<number>): Array<number> | undefined => {
  const n = vector.length
  if (matrix.some((row) => row.every((cell) => cell === 0))) return undefined
  // Each row over its own largest cell, so that the unit a row is in doesn't decide which of its cells is nothing.
  const a = matrix.map((row, index) => {
    const size = Math.max(...row.map(Math.abs))
    return [...row, vector[index] ?? 0].map((cell) => cell / size)
  })
  for (let column = 0; column < n; column++) {
    const head = a[column]
    const pivot = head?.[column]
    if (head === undefined || pivot === undefined || Math.abs(pivot) < ROUNDING) return undefined
    for (let row = column + 1; row < n; row++) {
      const target = a[row]
      if (target === undefined) return undefined
      const factor = (target[column] ?? 0) / pivot
      if (factor === 0) continue
      for (let k = column; k <= n; k++) target[k] = (target[k] ?? 0) - factor * (head[k] ?? 0)
    }
  }
  const out = new Array<number>(n).fill(0)
  for (let row = n - 1; row >= 0; row--) {
    const current = a[row]
    const diag = current?.[row]
    if (current === undefined || diag === undefined) return undefined
    let sum = current[n] ?? 0
    for (let k = row + 1; k < n; k++) sum -= (current[k] ?? 0) * (out[k] ?? 0)
    out[row] = sum / diag
  }
  return out
}

/** The numbers, with one of them moved on. */
const plus = (params: ReadonlyArray<number>, index: number, by: number): Array<number> => params.map((value, k) => (k === index ? value + by : value))

/** Numbers moved back inside the constraints: the least move that brings the ones broken to zero, again until none is. */
export const inside = (
  constraints: ((params: ReadonlyArray<number>) => ReadonlyArray<number>) | undefined,
  start: ReadonlyArray<number>
): ReadonlyArray<number> => {
  if (constraints === undefined) return start
  let params = start
  for (let round = 0; round < PROJECTIONS; round++) {
    const over = constraints(params).flatMap((value, which) => (value > FEASIBLE ? [{ value, which }] : []))
    if (over.length === 0) return params
    const tries = params.map((value, index) => {
      const step = Math.max(NUDGE, Math.abs(value) * NUDGE)
      return { step, moved: constraints(plus(params, index, step)) }
    })
    // Each broken constraint: how far over zero it is, and its slope in each number.
    const broken = over.map(({ value, which }) => ({ over: value, slopes: tries.map(({ step, moved }) => ((moved[which] ?? value) - value) / step) }))
    // The least move along those slopes that takes each broken one to zero: G^T (G G^T)^-1 (-g).
    const weights = linear(broken.map((a) => broken.map((b) => dot(a.slopes, b.slopes))), broken.map(({ over }) => -over))
    if (weights !== undefined) {
      params = List.zip(broken, weights).reduce((moved, [{ slopes }, weight]) => List.zipWith(moved, slopes, (value, slope) => value + weight * slope), params)
      continue
    }
    // No one move takes them all to zero, as where two say the same thing. The one that asks the longest move is
    // met, and the next round sees to the rest.
    const [first, ...others] = broken.flatMap((each) => {
      const steepness = dot(each.slopes, each.slopes)
      return steepness > 0 ? [{ ...each, steepness, asks: each.over / Math.sqrt(steepness) }] : []
    })
    if (first === undefined) return params
    const worst = others.reduce((most, each) => (each.asks > most.asks ? each : most), first)
    params = List.zipWith(params, worst.slopes, (value, slope) => value - (worst.over / worst.steepness) * slope)
  }
  return params
}

/** Where the slopes say a move of the numbers takes a list. */
const along = (from: Vector, slopes: ReadonlyArray<Vector>, move: ReadonlyArray<number>): Vector =>
  List.zipWith(slopes, move, (slope, by) => slope.map((each) => each * by)).reduce((sum, part) => List.zipWith(sum, part, (a, b) => a + b), from)

/**
 * The move that takes a list this far off its target onto it, or as near as a straight line gets: Gauss and Newton's
 * step, with Levenberg and Marquardt's damping held at `SHARED`.
 */
const straight = (slopes: ReadonlyArray<Vector>, off: Vector): ReadonlyArray<number> | undefined => {
  // Each number in the unit that moves the list a pixel, so that no number's own unit decides its share. One that
  // moves it nowhere stays where it is.
  const sizes = slopes.map((slope) => Math.hypot(...slope))
  const ways = List.zipWith(slopes, sizes, (slope, size) => (size === 0 ? slope.map(() => 0) : slope.map((each) => each / size)))
  const pulls = ways.map((a, i) => ways.map((b, j) => dot(a, b) + (i === j ? SHARED : 0)))
  const scaled = linear(pulls, ways.map((way) => -dot(way, off)))
  return scaled === undefined ? undefined : List.zipWith(scaled, sizes, (value, size) => (size === 0 ? 0 : value / size))
}

type Look = Readonly<{ params: ReadonlyArray<number>; point: Vector | undefined; gap: number }>
type Kept = Look & Readonly<{ length: number; isSettled: boolean }>

/**
 * The point's slope in a number of this value, where `moved` says where the point is with the number moved on by
 * so much. The slope is from a try a little way either side of the number, the one behind shorter than the one
 * ahead. Each try says how fast the point moves, and the two have to agree. Where they differ by no more
 * than rounding makes them, the step is too small for the draw to show, and one a hundred times longer is tried:
 * two tries of different lengths can't look alike by chance, as two of one length do where marks are rounded to a
 * tenth of a pixel. Where they differ by more, the point's path bends within the step, and one a tenth as long is
 * tried. If no length makes them agree, the one that came nearest is used. The slope is the two rates, each
 * weighed by the other's length. That is the slope of a circle as well as of a line, where a try on one side alone
 * is out by half the angle it spans.
 */
const slopeIn = (value: number, here: Vector, moved: (by: number) => Vector | undefined, nudges: number): Vector => {
  let nudge = Math.max(NUDGE, Math.abs(value) * NUDGE)
  // The slope whose two rates were nearest to agreeing, for where none agree.
  let nearest: Readonly<{ slope: Vector; by: number }> = { slope: here.map(() => 0), by: Infinity }
  for (let attempt = 0; attempt <= nudges; attempt++) {
    const back = nudge * SHORTER
    const ahead = moved(nudge)
    const behind = moved(-back)
    if (ahead === undefined || behind === undefined) {
      // A side that puts the point nowhere is left out, and the slope is from here to the other.
      const side = ahead ?? behind
      const by = ahead === undefined ? -back : nudge
      if (side !== undefined && distance(side, here) > 0) return List.zipWith(side, here, (a, b) => (a - b) / by)
      nudge *= 100
      continue
    }
    const fore = List.zipWith(ahead, here, (a, b) => (a - b) / nudge)
    const aft = List.zipWith(here, behind, (a, b) => (a - b) / back)
    const slope = List.zipWith(fore, aft, (a, b) => (a * back + b * nudge) / (nudge + back))
    const apart = distance(fore, aft)
    const steep = Math.hypot(...slope)
    if (steep > 0 && apart <= AGREE * steep) return slope
    if (steep > 0 && apart / steep < nearest.by) nearest = { slope, by: apart / steep }
    nudge *= apart * back <= 2 * ROUNDED ? 100 : 0.1
  }
  return nearest.slope
}

/** Each number's own move toward the target, as if it alone moved the list. */
const alone = (slopes: ReadonlyArray<Vector>, off: Vector): ReadonlyArray<number> =>
  slopes.map((slope) => {
    const steep = slope.reduce((sum, each) => sum + each ** 2, 0)
    return steep === 0 ? 0 : -dot(slope, off) / steep
  })

/** The numbers that bring the list nearest the target, from `start`, inside the constraints. */
export const solve = (problem: Problem, start: ReadonlyArray<number>, options: Options = {}): Answer => {
  const steps = options.steps ?? STEPS
  const near = options.near ?? NEAR
  const strict = options.strict ?? true
  const nudges = options.nudges ?? NUDGES
  let tries = 0
  const look = (params: ReadonlyArray<number>): Look => {
    tries++
    const point = problem.at(params)
    return { params, point, gap: point === undefined ? Infinity : distance(point, problem.target) }
  }
  // The best of a few lengths of one move from a place, and whether it is all the line has to give.
  const search = (from: Look, here: Vector, slopes: ReadonlyArray<Vector>, move: ReadonlyArray<number>, first: number): Kept | undefined => {
    // How fast the squared gap falls along the move, where it starts.
    const lead = along(here.map(() => 0), slopes, move)
    const fall = 2 * dot(lead, List.zipWith(here, problem.target, (a, b) => a - b))
    let kept: (Look & Readonly<{ length: number }>) | undefined
    let length = first
    for (let attempt = 0; attempt < TRIES; attempt++) {
      const free = List.zipWith(from.params, move, (value, by) => value + length * by)
      const next = inside(problem.constraints, free)
      const said = along(here, slopes, List.zipWith(next, from.params, (to, value) => to - value))
      const reach = distance(said, here)
      // The line says this try moves the point no further than counts: it is there, or held where it is.
      if (reach <= near) break
      const tried = look(next)
      const astray = tried.point === undefined ? Infinity : distance(tried.point, said)
      // A try is kept only if it landed near where the line said, and nearer the target than the last kept.
      const isBetter = (!strict || astray <= Math.max(ROUNDED, reach / 2)) && tried.gap < (kept ?? from).gap
      // A try worse than one already kept ends the search: the kept one stands.
      if (!isBetter && kept !== undefined) break
      // The parabola through the squared gap here, how fast it falls along the move, and where this try landed. Its
      // lowest point is the length to try next: no more than four times a try that was kept, and between a tenth
      // and a half of one that wasn't.
      const curve = (tried.gap ** 2 - from.gap ** 2 - fall * length) / length ** 2
      const most = isBetter ? 4 * length : length / 2
      const lowest = Math.min(Math.max(curve > 0 ? -fall / (2 * curve) : isBetter ? most : 0, length / 10), most)
      if (isBetter) {
        kept = { ...tried, length }
        // The parabola's lowest place is here, to a twentieth of the try's length. If it is here to within `near`
        // along the line as well, since a twentieth of a step a third of a pixel long is more than `near`, and the
        // try landed where the line said, to within `near`, and no constraint moved it, the line was true all the way
        // and nothing nearer is left to find. `inside` hands back the very list it was given where nothing was broken.
        const short = Math.abs(lowest - length)
        if (short <= 0.05 * length) return { ...kept, isSettled: next === free && astray <= near && (short / length) * reach <= near }
      }
      length = lowest
    }
    return kept === undefined ? undefined : { ...kept, isSettled: false }
  }
  let best = look(inside(problem.constraints, start))
  // How much of the line's own step the last kept one was. The next step starts at that length: near a dial's hub
  // the line says a fraction of the way every time, and a step judged at its own length would look too small to take.
  let length = 1
  for (let step = 0; step < steps && best.point !== undefined && best.gap > near; step++) {
    const from = best
    const here = best.point
    const slopes = from.params.map((value, index) => slopeIn(value, here, (by) => look(plus(from.params, index, by)).point, nudges))
    const off = List.zipWith(here, problem.target, (a, b) => a - b)
    const move = straight(slopes, off)
    if (move === undefined) break
    // Where a constraint holds the line's own step where it is, each number's own move is tried: along a limit
    // there can be a nearer place that the step to the target itself, moved back inside, never reaches.
    const kept = search(from, here, slopes, move, length) ?? search(from, here, slopes, alone(slopes, off), 1)
    if (kept === undefined) break
    best = kept
    length = kept.length
    if (kept.isSettled) break
  }
  return { params: best.params, point: best.point, gap: best.gap, tries }
}
