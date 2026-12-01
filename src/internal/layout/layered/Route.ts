// Follows Pele 1.13.0's layered layout (src/layout/layered.ts), which compoundLayout lays each level out with: its
// algorithm and constants. Portions Copyright (c) 2026 kepano, MIT License; the licence is in test/corpus/LICENSE-pele.
/**
 * Where each rank of a level sits along the flow, and each line's route through the ranks: from its upper end out
 * past the edge of that end's rank, through each bend and label it passes in a rank that holds more than bends,
 * and into its lower end from the edge of that end's rank. Between two of those points out of line a curved line
 * takes an S across the gap, a square one runs across on a track of its own, and a straight one runs straight.
 * A gap grows to hold its tracks, or to keep its curves from running too flat.
 */
import { lowerX, type Options, type Ranks, type Segment, upperX, type Vertex } from "./Graph.ts"

/** A point of a level: across the flow, and along it. */
export type Point = Readonly<{ x: number; y: number }>

/** Where a rank starts and ends along the flow. */
export type Band = Readonly<{ top: number; bottom: number }>

/** A gap grows to keep its curves at least this steep, up to this many times its usual height. */
const SLOPE = 0.125
const TALLEST = 3

/** Tracks keep this far from the ranks either side of their gap, this far apart where the gap grows to hold them, and at most this far apart. */
const TRACK = { margin: 18, pitch: 10, spread: 14 }

/** Levels, where curves turn to run across their gap, keep this far from its ranks and from each other. */
const LEVEL = { margin: 28, pitch: 12, spread: 12 }

/** A curve runs far across when it runs more than this many times as far as its gap is high. */
const WIDE = 2

/** Where the curves of a gap that run far across cross each other more than they run beside each other, the gap grows this tall for each step they run across. */
const CROSSED_SLOPE = 0.5

/** How far apart two points across the flow may be and still be in line. */
const IN_LINE = 0.5

/** Where a line runs across a gap: from a point on the rank above to one on the rank below, the gap's first rank, and its track. */
type Piece = { readonly from: number; readonly to: number; readonly rank: number; track: number }

/** Whether each rank is bare: between the first and the last, and holding nothing but bends. Lines pass it as if it weren't there. */
export const bareRanks = (ranks: Ranks): ReadonlyArray<boolean> =>
  ranks.map((rank, index) => index > 0 && index < ranks.length - 1 && rank.length > 0 && rank.every((vertex) => vertex.kind === "bend"))

const low = (piece: Piece): number => Math.min(piece.from, piece.to)
const high = (piece: Piece): number => Math.max(piece.from, piece.to)
const within = (x: number, piece: Piece): boolean => x >= low(piece) - IN_LINE && x <= high(piece) + IN_LINE
const overlaps = (a: Piece, b: Piece): boolean => low(a) < high(b) - IN_LINE && low(b) < high(a) - IN_LINE
/** Two pieces that leave from or reach one point, as the branches of a tree do, can share a track. */
const isMates = (a: Piece, b: Piece): boolean => Math.abs(a.from - b.from) < IN_LINE || Math.abs(a.to - b.to) < IN_LINE
const isClash = (a: Piece, b: Piece): boolean => overlaps(a, b) && !isMates(a, b)
const meets = (a: Piece, b: Piece): boolean => overlaps(a, b) || within(a.to, b) || within(a.from, b) || within(b.to, a) || within(b.from, a)
/** How often `a` crosses `b` when it runs on the higher track: its way down through `b`, and `b`'s way down to it. */
const crossedAbove = (a: Piece, b: Piece): number => (within(a.to, b) ? 1 : 0) + (within(b.from, a) ? 1 : 0)

/** Past this many pieces in one gap, the tracks are given in a plain order: weighing every pair would take too long. */
const WEIGHED = 400

/**
 * Gives the pieces of one gap tracks, and returns how many it takes. Each piece goes below those it crosses less
 * under, as far as can be: a piece is placed once all that should be above it are, or, where none is free, the one
 * with fewest still waiting. It takes the first track below theirs that no piece it would clash with is on.
 */
const lay = (pieces: ReadonlyArray<Piece>): number => {
  const sorted = [...pieces].sort((a, b) => high(b) - low(b) - (high(a) - low(a)) || low(a) - low(b))
  const above = new Map(sorted.map((piece) => [piece, new Set<Piece>()]))
  if (sorted.length <= WEIGHED) {
    sorted.forEach((a, index) => {
      for (let next = index + 1, b = sorted[next]; b !== undefined; b = sorted[++next]) {
        const order = meets(a, b) ? crossedAbove(a, b) - crossedAbove(b, a) : 0
        if (order !== 0) above.get(order < 0 ? b : a)?.add(order < 0 ? a : b)
      }
    })
  }
  const left = sorted.filter((piece) => piece.track < 0)
  const waiting = new Map(left.map((piece) => [piece, [...(above.get(piece) ?? [])].filter((other) => other.track < 0).length]))
  const below = new Map(left.map((piece): readonly [Piece, Array<Piece>] => [piece, []]))
  for (const [piece, uppers] of above) for (const upper of uppers) below.get(upper)?.push(piece)
  const onTrack: Array<Array<Piece>> = []
  while (left.length > 0) {
    const at = left.reduce((best, piece, index) => ((waiting.get(piece) ?? 0) < (waiting.get(left[best] ?? piece) ?? 0) ? index : best), 0)
    const [next] = left.splice(at, 1)
    if (next === undefined) break
    let track = Math.max(-1, ...[...(above.get(next) ?? [])].map((other) => other.track)) + 1
    while (onTrack[track]?.some((other) => isClash(next, other)) === true) track++
    next.track = track
    const mates = onTrack[track] ?? []
    mates.push(next)
    onTrack[track] = mates
    for (const lower of below.get(next) ?? []) waiting.set(lower, (waiting.get(lower) ?? 0) - 1)
  }
  return onTrack.length
}

const run = (piece: Piece): number => high(piece) - low(piece)

/**
 * The height the curves of one gap need, and how many levels they take. Curves that run far across beside each
 * other turn onto levels of their own to cross the gap on, with the short curves that meet them, so they can be
 * told apart. Where they cross each other more than they run beside each other, levels would only stretch the
 * crossings, and the gap grows tall instead. Otherwise each is one S, and the gap grows to keep them from running
 * too flat.
 */
const curving = (pieces: ReadonlyArray<Piece>, room: number, options: Options): Readonly<{ height: number; levels: number; wide: ReadonlyArray<Piece> }> => {
  const most = Math.max(...pieces.map(run))
  const plain = { height: Math.min(TALLEST * options.rankGap, most * SLOPE), levels: 0, wide: [] }
  const wide = options.lines === "curved" ? pieces.filter((piece) => run(piece) > WIDE * room) : []
  const isLevelled = lay(wide) > 1
  for (const piece of wide) piece.track = -1
  if (!isLevelled) return plain
  let crossed = 0
  let beside = 0
  wide.forEach((a, index) => {
    for (let next = index + 1, b = wide[next]; b !== undefined; b = wide[++next]) {
      if (!overlaps(a, b)) continue
      if (a.to < a.from !== b.to < b.from) crossed++
      else if (!isMates(a, b)) beside++
    }
  })
  if (crossed > beside) return { ...plain, height: Math.min(TALLEST * options.rankGap, most * CROSSED_SLOPE) }
  const levels = lay(pieces.filter((piece) => wide.some((other) => other === piece || meets(piece, other))))
  return { height: 2 * LEVEL.margin + (levels - 1) * LEVEL.pitch, levels, wide }
}

/** The points a line stops at on its way from its upper end to its lower end: its two ends and what it passes in ranks that aren't bare. */
const stopsOf = (chain: ReadonlyArray<Segment>, bare: ReadonlyArray<boolean>): ReadonlyArray<Readonly<{ vertex: Vertex; x: number }>> => {
  const first = chain[0]
  const last = chain.at(-1)
  if (first === undefined || last === undefined) return []
  const passed = chain.slice(1).map((segment) => segment.upper).filter((vertex) => bare[vertex.rank] !== true)
  return [{ vertex: first.upper, x: upperX(first) }, ...passed.map((vertex) => ({ vertex, x: vertex.x })), { vertex: last.lower, x: lowerX(last) }]
}

export type Routed = Readonly<{
  bands: ReadonlyArray<Band>
  /** Each line's points from its upper end to its lower end. */
  routes: ReadonlyArray<ReadonlyArray<Point>>
}>

/** The bands of the ranks and the routes of the lines, given as chains of segments from each line's upper end. */
export const route = (ranks: Ranks, chains: ReadonlyArray<ReadonlyArray<Segment>>, options: Options, step: number): Routed => {
  const last = ranks.length - 1
  const hasPorts = (index: number, kind: Vertex["kind"]): boolean => (ranks[index] ?? []).some((vertex) => vertex.kind === kind)
  const nearPorts = (index: number): boolean => (hasPorts(0, "start") && index < step) || (hasPorts(last, "end") && index >= last - step)
  const gaps = ranks.map((_, index) => (index === last ? 0 : (nearPorts(index) ? options.portGap : options.rankGap) / step))
  const bare = bareRanks(ranks)
  const stops = chains.map((chain) => stopsOf(chain, bare))
  const piecesOf = stops.map((line) =>
    line.slice(1).map((stop, index): Piece => ({ from: line[index]?.x ?? stop.x, to: stop.x, rank: line[index]?.vertex.rank ?? 0, track: -1 }))
  )
  const pieces = piecesOf.flat()
  const below = ranks.map((_, index) => {
    let next = index + 1
    while (bare[next] === true) next++
    return next
  })
  const roomBelow = (index: number): number => gaps.slice(index, below[index]).reduce((total, gap) => total + gap, 0)
  const tracks = new Map<number, number>()
  const wide = new Set<Piece>()
  const crossingBelow = ranks.map((): Array<Piece> => [])
  for (const piece of pieces) if (Math.abs(piece.from - piece.to) >= IN_LINE) crossingBelow[piece.rank]?.push(piece)
  crossingBelow.forEach((crossing, index) => {
    if (crossing.length === 0) return
    const room = roomBelow(index)
    const count = options.lines === "square" ? lay(crossing) : 0
    const curves = options.lines === "square" ? { height: 2 * TRACK.margin + (count - 1) * TRACK.pitch, levels: count, wide: crossing } : curving(crossing, room, options)
    tracks.set(index, curves.levels)
    for (const piece of curves.wide) wide.add(piece)
    gaps[index] = (gaps[index] ?? 0) + Math.max(0, curves.height - room)
  })
  const bands: Array<Band> = []
  ranks.reduce((top, rank, index) => {
    const bottom = top + Math.max(0, ...rank.map((vertex) => vertex.along))
    bands.push({ top, bottom })
    return bottom + (gaps[index] ?? 0)
  }, 0)
  const band = (index: number): Band => bands[index] ?? { top: 0, bottom: 0 }
  const middle = (vertex: Vertex): number => (band(vertex.rank).top + band(vertex.rank).bottom) / 2
  const spacing = options.lines === "square" ? TRACK : LEVEL
  const trackAt = (piece: Piece, track: number): number => {
    const top = band(piece.rank).bottom
    const bottom = band(below[piece.rank] ?? piece.rank).top
    const count = tracks.get(piece.rank) ?? 1
    const pitch = count > 1 ? Math.min(spacing.spread, (bottom - top - 2 * spacing.margin) / (count - 1)) : 0
    return (top + bottom) / 2 + (track - (count - 1) / 2) * pitch
  }
  // A piece on a track runs across on it. A short curve among levels runs straight until it is past the level
  // before its own, and turns in one S from there, so it crosses none of them.
  const acrossOf = (piece: Piece | undefined): ReadonlyArray<Point> =>
    piece === undefined || piece.track < 0
      ? []
      : wide.has(piece)
      ? [{ x: piece.from, y: trackAt(piece, piece.track) }, { x: piece.to, y: trackAt(piece, piece.track) }]
      : piece.track > 0
      ? [{ x: piece.from, y: trackAt(piece, piece.track - 1) }]
      : []
  // A line leaves its upper end's side and runs to the edge of the end's rank, runs through what it passes from
  // the top of its rank to the bottom, and runs from the edge of its lower end's rank into its side.
  const routes = stops.map((line, at) =>
    withoutRepeats(line.flatMap(({ vertex, x }, index): ReadonlyArray<Point> => {
      const { top, bottom } = band(vertex.rank)
      const ys = index === 0 ? [middle(vertex) + vertex.along / 2, bottom] : index === line.length - 1 ? [top, middle(vertex) - vertex.along / 2] : [top, bottom]
      return [...ys.map((y) => ({ x, y })), ...acrossOf(piecesOf[at]?.[index])]
    }))
  )
  return { bands, routes }
}

/** The points with each that repeats the one before it left out. */
export const withoutRepeats = (points: ReadonlyArray<Point>): ReadonlyArray<Point> =>
  points.filter((point, index) => {
    const before = points[index - 1]
    return before === undefined || Math.abs(point.x - before.x) >= 0.01 || Math.abs(point.y - before.y) >= 0.01
  })

/** Where a vertex's middle is along the flow. */
export const alongOf = (bands: ReadonlyArray<Band>, vertex: Vertex): number => {
  const band = bands[vertex.rank] ?? { top: 0, bottom: 0 }
  return (band.top + band.bottom) / 2
}
