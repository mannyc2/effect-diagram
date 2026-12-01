/**
 * A scene: several tracks on one stage, each one thing, such as a figure, a diagram, a camera or a page, and each a
 * fold over its own cues in the order they are written, all anchored on one script's words and on each other. A cue
 * comes on a time, a word, another cue's end (`after`) or the latest of several, as a score's does, and its length
 * comes from its track's state where it starts, so an act that `lands` lands on its word. `resolve` folds every track
 * into one plan, data, with the problems that stop a cue, each at its path in the scene with a fix: a cue that starts
 * before the one before it on its track has ended, an anchor on nothing, and tracks that wait on each other. A track
 * may read the plans of the tracks its staff names, as a camera reads a figure's acts. `frame` reads a plan at a time
 * and keeps nothing; `reach` lists the spans in which two plans show something different, with no frame drawn.
 *
 * @since 0.1.0
 */
import { Function, Option, Result, Schema } from "effect"
import { json, problem, resolveAnchor } from "../../internal/score/Anchors.ts"
import * as Problem from "../../model/Problem.ts"
import * as Cue from "../Cue.ts"
import type * as Page from "../act/Page.ts"
import * as Track from "./Track.ts"

/**
 * How near two times are, in milliseconds, to be one: a frame's time is a sum of thirds, so a cue that starts this
 * near the one before it ends doesn't overlap it, and a frame this near a cue's start shows it.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const TIE = 0.5

/**
 * A staff of a scene, as a score has one for each instrument: the name of the track whose cues it holds, the tracks
 * whose plans that track reads, and its cues, each as the track's own cue Schema reads it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Staff = Readonly<{ name: string; reads?: ReadonlyArray<string> | undefined; cues: ReadonlyArray<unknown> }>

/**
 * A staff of a scene.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Staff: Schema.Codec<Staff> = Schema.Struct({
  name: Schema.String.annotate({ description: "The name of the track whose cues it holds, as the resolve's tracks name it" }),
  reads: Schema.optional(Schema.Array(Schema.String).annotate({ description: "The names of the tracks whose plans its track reads" })),
  cues: Schema.Array(Schema.Unknown).annotate({ description: "Its cues, in the order its track folds them" })
}).annotate({ title: "Staff", description: "The cues of one track of a scene" })

/**
 * A scene: its staves, the words of the script its cues are anchored on, and how long it is, where it is longer than
 * its last cue.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Scene = Readonly<{ tracks: ReadonlyArray<Staff>; words?: Cue.Words | undefined; duration?: number | undefined }>

/**
 * A scene.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Scene: Schema.Codec<Scene> = Schema.Struct({
  tracks: Schema.Array(Staff),
  words: Schema.optional(Cue.Words),
  duration: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "How long the scene is, in milliseconds, where it is longer than its last cue" }))
}).annotate({ title: "Scene", description: "Several tracks on one stage, each a fold over its own cues" })

/**
 * The tracks a scene is resolved with, each by the name its staff gives.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Tracks = Readonly<Record<string, Track.Any>>

/**
 * How a scene is resolved: its tracks by name, and the page's layout where a track reads one.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Options<T extends Tracks = Tracks> = Readonly<{ tracks: T; layout?: Page.Layout | undefined }>

/**
 * A staff resolved: its name, where its track starts, each cue it applied, in the order written, and every cue's span,
 * none for a cue whose anchor has no time.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Played = Readonly<{
  name: string
  start: unknown
  steps: ReadonlyArray<Track.Step<unknown, Track.Timed>>
  spans: ReadonlyArray<Track.Span | undefined>
}>

/**
 * A scene resolved: the scene, its tracks, each staff played, how long it is, and every problem its cues have. A cue
 * with a problem that stops it is left out, so its track goes on from the cue before it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Plan<T extends Tracks = Tracks> = Readonly<{
  scene: Scene
  tracks: T
  played: ReadonlyArray<Played>
  duration: number
  problems: ReadonlyArray<Problem.Problem>
}>

/**
 * A span in which two plans show something different on one track, in milliseconds; -Infinity and Infinity are before
 * the first cue and after the last.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Reach = Readonly<{ track: string; start: number; end: number }>

// ---------------------------------------------------------------------------------------------- resolving

/** The index of the step a track shows at a time: the last applied, as written, that has started by then. */
const activeAt = (steps: ReadonlyArray<Track.Step<unknown, Track.Timed>>, ms: number): number => {
  let active = -1
  steps.forEach((step, index) => {
    if (step.span.start - TIE <= ms) active = index
  })
  return active
}

/** What a staff's track shows at a time, from its plan alone. */
const shownAt = (track: Track.Any, played: Played, ms: number): unknown => {
  const step = played.steps[activeAt(played.steps, ms)]
  return step === undefined ? played.start : track.at(step, ms)
}

/** A staff as it is being resolved. */
type Row = {
  readonly staff: Staff
  readonly at: number
  readonly track: Track.Any | undefined
  readonly cues: ReadonlyArray<Track.Timed | undefined>
  readonly steps: Array<Track.Step<unknown, Track.Timed>>
  readonly spans: Array<Track.Span | undefined>
  readonly last: Map<string, Readonly<{ end: number; index: number }>>
  state: unknown
  next: number
  busy: boolean
}

/** The staves whose reads come back round to them, by their places: none of them can be resolved. */
const cyclesOf = (staves: ReadonlyArray<Staff>, byName: ReadonlyMap<string, number>): ReadonlySet<number> => {
  const returns = (start: number): boolean => {
    const seen = new Set<number>()
    const walk = (at: number): boolean =>
      (staves[at]?.reads ?? []).some((name) => {
        const to = byName.get(name)
        if (to === undefined || seen.has(to)) return false
        if (to === start) return true
        seen.add(to)
        return walk(to)
      })
    return walk(start)
  }
  return new Set(staves.flatMap((_, index) => (returns(index) ? [index] : [])))
}

/** Each staff by its name, and the problems of names given twice or not found. */
const namesOf = <T extends Tracks>(scene: Scene, tracks: T, problems: Array<Problem.Problem>) => {
  const byName = new Map<string, number>()
  scene.tracks.forEach((staff, index) => {
    const twice = byName.get(staff.name)
    if (twice !== undefined) problems.push(problem("scene-staff-twice", `/tracks/${index}/name`, `Staves ${twice} and ${index} are both "${staff.name}".`, "A track folds one staff's cues, in the order written.", "Put the cues of one track on one staff."))
    else byName.set(staff.name, index)
    if (!Object.hasOwn(tracks, staff.name)) {
      const near = Option.getOrUndefined(Problem.closest(staff.name, Object.keys(tracks)))
      problems.push(problem("scene-no-track", `/tracks/${index}/name`, `Staff ${index} is for the track "${staff.name}", which the scene wasn't resolved with.`, "A staff's cues are folded by the track of its name.", `Name a track the scene is resolved with: ${Problem.quoted(Object.keys(tracks))}.`, near === undefined ? undefined : { op: "replace", path: `/tracks/${index}/name`, value: near }))
    }
  })
  scene.tracks.forEach((staff, index) =>
    (staff.reads ?? []).forEach((name, at) => {
      if (byName.has(name)) return
      const near = Option.getOrUndefined(Problem.closest(name, [...byName.keys()]))
      problems.push(problem("scene-no-read", `/tracks/${index}/reads/${at}`, `Staff ${index} reads "${name}", which no staff of the scene is.`, "A track reads the plan of another track of the scene.", `Name a staff of the scene: ${Problem.quoted([...byName.keys()])}.`, near === undefined ? undefined : { op: "replace", path: `/tracks/${index}/reads/${at}`, value: near }))
    })
  )
  return byName
}

/**
 * A scene resolved with its tracks: every staff folded by its track, in the order its cues are written, each cue at
 * the time its anchor gives, starting there or landing there, for as long as its track says from the state before it.
 * A staff is resolved after the staves it reads. It never throws: a cue its track can't read, an anchor on nothing, a
 * cue that starts before the one before it on its track has ended, a track the scene wasn't resolved with, and staves
 * or cues that wait on each other are each a problem at its path in the scene, with a fix where one is known.
 * Data-first or in a pipe.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const resolve: {
  <T extends Tracks>(options: Options<T>): (scene: Scene) => Plan<T>
  <T extends Tracks>(scene: Scene, options: Options<T>): Plan<T>
} = /* @__PURE__ */ Function.dual(2, <T extends Tracks>(scene: Scene, options: Options<T>): Plan<T> => {
  const problems: Array<Problem.Problem> = []
  const byName = namesOf(scene, options.tracks, problems)
  // Each cue's place by its id, as its staff's cues are read.
  const ids = new Map<string, Readonly<{ staff: number; cue: number }>>()
  const stuck = cyclesOf(scene.tracks, byName)
  const rows: ReadonlyArray<Row> = scene.tracks.map((staff, index) => {
    const track = Object.hasOwn(options.tracks, staff.name) && !stuck.has(index) ? options.tracks[staff.name] : undefined
    if (stuck.has(index)) problems.push(problem("scene-cycle", `/tracks/${index}/reads`, `Staff ${index}, "${staff.name}", reads a track that reads it.`, "A track reads the plans of tracks resolved before it, so two that read each other have no order.", "Take one of the reads away: what one track reads of another, the other can't read of it."))
    const cues = staff.cues.map((cue, at) => {
      if (track === undefined) return undefined
      const decoded = track.decode(cue)
      if (Result.isFailure(decoded)) {
        problems.push(problem("scene-cue", `/tracks/${index}/cues/${at}`, `Cue ${at} of "${staff.name}" isn't one its track reads: ${decoded.failure}`, "A staff's cues are its track's own.", "Write the cue as its track's cue Schema has it."))
        return undefined
      }
      const id = decoded.success.id
      if (id !== undefined) {
        const twice = ids.get(id)
        if (twice !== undefined) problems.push(problem("scene-id-twice", `/tracks/${index}/cues/${at}/id`, `Cue ${at} of "${staff.name}" is named "${id}", as cue ${twice.cue} of staff ${twice.staff} is.`, "An anchor's after names one cue.", "Give each cue a name of its own."))
        else ids.set(id, { staff: index, cue: at })
      }
      return decoded.success
    })
    return { staff, at: index, track, cues, steps: [], spans: [], last: new Map(), state: track?.start, next: 0, busy: false }
  })
  const words = scene.words ?? {}

  /** The time an anchor gives, or none where it has a problem, which it adds, or waits on a cue that has none. */
  const timeOf = (anchor: Cue.Anchor, path: string): number | undefined =>
    resolveAnchor(anchor, path, {
      prefix: "scene",
      container: "the scene",
      words,
      cueNames: () => [...ids.keys()],
      afterEnd: (name, at) => {
        const other = ids.get(name)
        return other === undefined ? "missing" : endOf(other.staff, other.cue, at)
      },
      who: (at) => `The cue at ${at}`,
      problems
    })

  /** The end of a cue, resolving its staff up to it; none where it has no time or waits on the cue asking. */
  const endOf = (staff: number, cue: number, asking: string): number | undefined => {
    const row = rows[staff]
    if (row === undefined) return undefined
    if (cue >= row.next) {
      if (row.busy) {
        problems.push(problem("scene-cycle", asking, `The cue at ${asking} waits on cue ${cue} of "${row.staff.name}", which waits on it.`, "Cues that wait on each other have no time, and a track's cues come in the order written.", "Anchor one of them on a time or a word."))
        return undefined
      }
      advance(row, cue)
    }
    return row.spans[cue]?.end
  }

  const reader = (row: Row): Track.Reader => {
    const reads = new Set(row.staff.reads ?? [])
    const readable = (name: string): Readonly<{ track: Track.Any; played: Played }> | undefined => {
      const other = reads.has(name) ? byName.get(name) : undefined
      const read = other === undefined ? undefined : rows[other]
      return read?.track === undefined ? undefined : { track: read.track, played: playedOf(read) }
    }
    return {
      steps: (name) => readable(name)?.played.steps,
      frame: (name, ms) => {
        const read = readable(name)
        return read === undefined ? undefined : shownAt(read.track, read.played, ms)
      }
    }
  }

  /** One cue of a staff resolved: its span and the state it leaves, kept unless it overlaps the one before it on its channel. */
  const resolveCue = (row: Row, track: Track.Any, index: number): void => {
    const cue = row.cues[index]
    const path = `/tracks/${row.at}/cues/${index}`
    const anchor = cue === undefined ? undefined : timeOf(cue.at, `${path}/at`)
    if (cue === undefined || anchor === undefined) return
    const input: Track.Input = { path, anchor, time: timeOf, layout: options.layout, read: reader(row) }
    const from = row.state
    const length = track.length(from, cue, input)
    const lead = Number.isFinite(length.lead) ? Math.max(0, length.lead) : 0
    const tail = Number.isFinite(length.tail) ? Math.max(0, length.tail) : 0
    const start = cue.align === "lands" ? anchor - lead : anchor
    const placed: Track.Span = { start, lands: start + lead, end: start + lead + tail }
    // A track that places the cue itself, as an act that waits does, says where it went.
    const applied = track.apply(from, cue, placed, input)
    const span = applied.span ?? placed
    row.spans[index] = span
    if (span.start < -TIE) problems.push(problem("scene-too-soon", `${path}/at`, `Cue ${index} of "${row.staff.name}" would start ${Math.round(-span.start)} ms before the scene does.`, "Nothing is shown before the scene starts.", "Anchor it later.", undefined, "warning"))
    const channel = track.channel === undefined ? "" : track.channel(cue)
    const before = row.last.get(channel)
    if (before !== undefined && span.start < before.end - TIE) {
      const named = row.cues[before.index]?.id
      problems.push(problem(
        "scene-overlap",
        `${path}/at`,
        `Cue ${index} of "${row.staff.name}" starts at ${Math.round(span.start)} ms, before cue ${before.index} has ended at ${Math.round(before.end)} ms.`,
        "A track plays one cue at a time: one that starts before the last has ended cuts it short.",
        named === undefined ? `Give cue ${before.index} an id, and anchor this one after it.` : `Anchor it after "${named}", or on the latest of its anchor and that.`,
        named === undefined ? undefined : { op: "replace", path: `${path}/at`, value: json({ max: [cue.at, { after: named }] }) }
      ))
      return
    }
    problems.push(...applied.problems)
    if (applied.to === undefined) return
    row.steps.push({ index, path, cue, span, from, to: applied.to })
    row.state = applied.to
    row.last.set(channel, { end: span.end, index })
  }

  /** A staff resolved up to a cue of it, the staves it reads first. */
  const advance = (row: Row, upTo: number): void => {
    const track = row.track
    if (track === undefined) {
      row.next = row.cues.length
      return
    }
    row.busy = true
    for (const name of row.next === 0 ? (row.staff.reads ?? []) : []) {
      const other = byName.get(name)
      const read = other === undefined ? undefined : rows[other]
      if (read === undefined || read.next >= read.cues.length) continue
      if (read.busy) problems.push(problem("scene-cycle", `/tracks/${row.at}/reads`, `"${row.staff.name}" reads "${name}", whose cues wait on its own.`, "A track reads the whole plan of the tracks it reads, so their cues can't wait on its own.", "Anchor the cues of the one it reads on a time or a word, or take the read away."))
      else advance(read, read.cues.length - 1)
    }
    // A cue counts as resolved once it is: one that waits on the cue being resolved finds the staff busy.
    while (row.next <= upTo && row.next < row.cues.length) {
      resolveCue(row, track, row.next)
      row.next++
    }
    row.busy = false
  }

  rows.forEach((row) => advance(row, row.cues.length - 1))
  const played = rows.map(playedOf)
  const last = Math.max(0, ...played.flatMap((each) => each.steps.map((step) => step.span.end)))
  if (scene.duration !== undefined && scene.duration < last - TIE) problems.push(problem("scene-past-end", "/duration", `The scene is ${scene.duration} ms long, and its last cue ends at ${Math.round(last)}.`, "A scene lasts until its last cue ends.", `Make it ${Math.ceil(last)} ms or longer.`, { op: "replace", path: "/duration", value: Math.ceil(last) }, "warning"))
  return { scene, tracks: options.tracks, played, duration: Math.max(scene.duration ?? 0, last), problems }
})

/** A staff's resolve as a plan holds it. */
const playedOf = (row: Row): Played => ({ name: row.staff.name, start: row.track?.start, steps: row.steps, spans: row.spans })

// ---------------------------------------------------------------------------------------------- reading a plan

/**
 * What a plan shows at a time: each track's state by its staff's name, the state its last cue as written that has
 * started by then shows, or where it starts before any. It reads the plan alone and keeps nothing, so a time gives the
 * same frame however it is reached. Data-first or in a pipe.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const frame: {
  (ms: number): (plan: Plan) => Readonly<Record<string, unknown>>
  (plan: Plan, ms: number): Readonly<Record<string, unknown>>
} = /* @__PURE__ */ Function.dual(2, (plan: Plan, ms: number): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    plan.played.flatMap((played) => {
      const track = Object.hasOwn(plan.tracks, played.name) ? plan.tracks[played.name] : undefined
      const entry: readonly [string, unknown] = [played.name, track === undefined ? undefined : shownAt(track, played, ms)]
      return track === undefined ? [] : [entry]
    })
  ))

/** Whether two values are the same data: functions aside, as a state's own closures are made again with it. */
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (typeof a === "function" && typeof b === "function") return true
  if (typeof a === "number" && typeof b === "number") return Number.isNaN(a) && Number.isNaN(b)
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (a instanceof Map && b instanceof Map) return a.size === b.size && [...a].every(([key, value]) => b.has(key) && same(value, b.get(key)))
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every((key) => same(Reflect.get(a, key), Reflect.get(b, key)))
}

/** What a track shows between two of its times, so two plans are compared there: a step, or a state at rest. */
type Shown = Readonly<{ step: Track.Step<unknown, Track.Timed> } | { rest: unknown }>

const shownOver = (track: Track.Any, played: Played, ms: number): Shown => {
  const step = played.steps[activeAt(played.steps, ms)]
  if (step === undefined) return { rest: played.start }
  return ms >= Track.restsOf(track, step) ? { rest: step.to } : { step }
}

/** A cue but for when it comes, which its span says: a track draws a cue from its span, not from its anchor. */
const drawn = (cue: Track.Timed): unknown => {
  const { id: _id, at: _at, align: _align, ...rest } = cue
  return rest
}

const sameShown = (a: Shown, b: Shown): boolean =>
  "rest" in a && "rest" in b
    ? same(a.rest, b.rest)
    : "step" in a && "step" in b
      ? same(drawn(a.step.cue), drawn(b.step.cue)) && same(a.step.span, b.step.span) && same(a.step.from, b.step.from) && same(a.step.to, b.step.to)
      : false

/**
 * The spans in which two plans of one scene's tracks show something different, track by track, read off the plans with
 * no frame drawn: where the cue a track shows differs, but for its anchor, which its span says, or its span or its
 * states, or, once both have come to rest, the state each rests in. A track only one plan has differs throughout. It
 * holds a track to its contract: `at` reads a step's cue, span and states, and gives the state it rests in from the time
 * `rests` says. Data-first or in a pipe.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const reach: {
  (that: Plan): (self: Plan) => ReadonlyArray<Reach>
  (self: Plan, that: Plan): ReadonlyArray<Reach>
} = /* @__PURE__ */ Function.dual(2, (self: Plan, that: Plan): ReadonlyArray<Reach> => {
  const names = [...new Set([...self.played.map((each) => each.name), ...that.played.map((each) => each.name)])]
  return names.flatMap((name): ReadonlyArray<Reach> => {
    const a = self.played.find((each) => each.name === name)
    const b = that.played.find((each) => each.name === name)
    const trackA = Object.hasOwn(self.tracks, name) ? self.tracks[name] : undefined
    const trackB = Object.hasOwn(that.tracks, name) ? that.tracks[name] : undefined
    if (a === undefined || b === undefined || trackA === undefined || trackB === undefined) return [{ track: name, start: -Infinity, end: Infinity }]
    // A track shows one step, or one state at rest, between each two of these.
    const rests = [...a.steps.map((step) => Track.restsOf(trackA, step)), ...b.steps.map((step) => Track.restsOf(trackB, step))]
    const edges = [...new Set([...a.steps, ...b.steps].map((step) => step.span.start - TIE).concat(rests))].filter((edge) => Number.isFinite(edge)).sort((x, y) => x - y)
    const from = [-Infinity, ...edges]
    const out: Array<Reach> = []
    from.forEach((start, index) => {
      const end = from[index + 1] ?? Infinity
      const at = Number.isFinite(start) ? start : (edges[0] ?? 0) - 1
      if (sameShown(shownOver(trackA, a, at), shownOver(trackB, b, at))) return
      const previous = out[out.length - 1]
      if (previous !== undefined && previous.end === start) out[out.length - 1] = { ...previous, end }
      else out.push({ track: name, start, end })
    })
    return out
  })
})
