/**
 * Random scores of every type, for the score's laws (test/ScoreLaws.test.ts): a run's choices made into a score, and
 * each law's breaks over the score's frames.
 */
import { JsonPatch, Result, Schema } from "effect"
import { Mark, Motion, Part, Problem, Selector, Type } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { type Cue, Score } from "effect-diagram/score"
import { TestStates } from "effect-diagram/testing"
import type { typeOf } from "./reading.ts"

/** A line of a script, a word every 350 ms from 200, each said for 250. */
const LINE = "L01"
const SAID = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"] as const
const WORDS: Cue.Words = { [LINE]: SAID.map((word, at) => [word, 200 + at * 350, 450 + at * 350] as [string, number, number]) }

/** How long each score is, and the rate its frames are checked at. */
const DURATION = 6000
const FPS = 12

const Choice = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 255 }))

/**
 * One cue as its choices: its kind (Edit, Vary, Step, Pin, Camera, Follow, Drag, Pose, Restyle, Cut), what it is
 * anchored on (a time, a word, the cue before it), a delay, how long it is, a pick among the parts, steps or choices it
 * names, its edits, and its order.
 */
const Cued = Schema.Struct({
  kind: Choice,
  anchor: Choice,
  delay: Schema.Int.check(Schema.isBetween({ minimum: -100, maximum: 300 })),
  length: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 900 })),
  pick: Choice,
  edits: Schema.Array(TestStates.Edit).check(Schema.isMaxLength(3)),
  order: Choice
})

/** A run: the seed that picks the state a score starts from, and its cues' choices. */
export const Run = Schema.Struct({
  seed: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1_000_000 })),
  cues: Schema.Array(Cued).check(Schema.isBetweenLength(1, 5))
})

const KINDS = ["Edit", "Vary", "Step", "Pin", "Camera", "Follow", "Drag", "Pose", "Restyle", "Cut"] as const

/** The kinds of camera set-up a random Cut cuts to. */
const SETUPS = ["full", "close", "push", "hand-held"] as const

/** The tones a random look paints a part in. */
const TONES = ["accent", "muted", "series-2", "series-5"] as const
const ORDERS = [undefined, "reading", "drawn", "steps"] as const

const json = (value: unknown): Schema.Json => JSON.parse(JSON.stringify(value ?? null))

export type Built = Readonly<{ score: Score.Score; landsOn: ReadonlyMap<number, unknown> }>

/** A random score of a type: from a state, each cue's choices made into a cue against the model the cues before leave. */
export const scoreOf = (module: ReturnType<typeof typeOf>, start: TestStates.State, run: typeof Run.Type): Built => {
  let state = start
  const cues: Array<Cue.Cue> = []
  const landsOn = new Map<number, unknown>()
  const rules = Drag.of(module)
  // The score's poses, each on one of two layers, and on each layer what puts back the pose on it.
  const poses: Record<string, Score.Pose> = {}
  const backs = new Map<string, ReadonlyArray<JsonPatch.JsonPatchOperation>>()
  // The score's looks, each a rule painting one part.
  const looks: Record<string, Score.Look> = {}
  // And its camera set-ups, each framing one part.
  const setups: Record<string, Score.Setup> = {}
  // Drawn as a score draws, a still.
  const draw = (model: unknown) => Type.still(module.type, model)
  for (const cued of run.cues) {
    const index = cues.length
    const kind = KINDS[cued.kind % KINDS.length] ?? "Edit"
    // Each cue after the first starts once the one before it ends, on a word where it waits for one, so the cues
    // play in the order they are made and each is made against the model the ones before it leave.
    const after: Cue.Anchor = { after: `c${index - 1}`, delay: Math.abs(cued.delay) }
    const word: Cue.Anchor = { line: LINE, word: SAID[cued.anchor % SAID.length] ?? "one", delay: cued.delay }
    const at: Cue.Anchor = index === 0 ? (cued.anchor % 2 === 0 ? { ms: (cued.anchor * 23) % 3000 } : word) : cued.anchor % 2 === 0 ? after : { max: [after, word] }
    const base = { id: `c${index}`, at, duration: cued.length }
    const picture = draw(state.model)
    // A part the drawing draws, for a camera to aim at or follow.
    const instances = Part.instances(module.Model, state.model)
    const parts = instances.filter((each) => each.part !== Part.DIAGRAM && Selector.marks(picture, { [each.part]: each.key }, instances).length > 0)
    const instance = parts[cued.pick % Math.max(1, parts.length)]
    const selector: Selector.Selector | null = instance === undefined ? null : { [instance.part]: instance.key }
    switch (kind) {
      case "Edit":
      case "Vary":
      case "Pose": {
        // A pose's edits are made against the model with the pose before it on its layer put back, as it plays, and
        // only where the score takes that model: a pose put back over what a cue between changed can leave one its
        // type's check refuses.
        const layer = `l${cued.order % 2}`
        const rested = kind === "Pose" ? Result.try(() => JsonPatch.apply(backs.get(layer) ?? [], json(state.model))) : Result.succeed(json(state.model))
        if (Result.isFailure(rested) || !Schema.is(module.Model)(rested.success) || Problem.errors(module.type.check(rested.success)).length > 0) break
        const from: TestStates.State = { ...state, model: rested.success }
        // Each edit kept where the type's Schema holds what it leaves, as a cue's must: an edit is checked by the type's check alone.
        const after = cued.edits.reduce<TestStates.State>((at, choice) => {
          const edited = TestStates.edit(at, choice)
          return Schema.is(module.Model)(edited.model) ? edited : at
        }, from)
        const patch = JsonPatch.get(json(from.model), json(after.model))
        if (kind === "Pose") {
          poses[`p${index}`] = { layer, patch }
          backs.set(layer, JsonPatch.get(json(after.model), json(from.model)))
          cues.push({ _tag: "Pose", ...base, pose: `p${index}` })
          state = after
          break
        }
        const order = ORDERS[cued.order % ORDERS.length]
        cues.push(kind === "Edit"
          ? { _tag: "Edit", ...base, patch, ...(order === undefined ? {} : { order }), ...(cued.pick % 2 === 0 ? { trace: true } : {}) }
          : { _tag: "Vary", ...base, patch })
        state = after
        break
      }
      case "Step": {
        const steps = module.type.steps?.(state.model) ?? []
        cues.push({ _tag: "Step", ...base, step: steps.length === 0 ? null : cued.pick % steps.length })
        break
      }
      case "Pin": {
        const mark = picture.marks[cued.pick % Math.max(1, picture.marks.length)]
        cues.push({ _tag: "Pin", ...base, part: mark?.id ?? null })
        break
      }
      case "Camera":
        cues.push({ _tag: "Camera", ...base, on: cued.order % 3 === 0 ? null : selector, pad: cued.order % 40 })
        break
      case "Follow":
        if (selector !== null) cues.push({ _tag: "Follow", id: base.id, at, until: { max: [at], delay: 300 + cued.length }, on: selector })
        break
      case "Drag": {
        const pressed = picture.marks.filter((mark) => mark.press === true)
        const part = pressed[cued.pick % Math.max(1, pressed.length)]
        // A cue names its choice by its label, so only a choice whose label is its own.
        const all = part === undefined ? [] : Drag.choices(rules, state.model, part.id, draw).choices
        const listed = all.filter((each) => all.filter((other) => other.label === each.label).length === 1)
        const choice = listed[cued.order % Math.max(1, listed.length)]
        // And one its drag reaches: a choice that doesn't draw the part has nowhere to drag it to.
        if (part === undefined || choice === undefined || Result.isFailure(Drag.perform(rules, state.model, part.id, choice.label, { draw, steps: 1 }))) break
        landsOn.set(index, choice.state)
        cues.push({ _tag: "Drag", ...base, part: part.id, to: choice.label })
        state = { ...state, model: choice.state }
        break
      }
      case "Cut": {
        // A set-up of one part, of a kind, with room round it, and a cue that cuts to it, at once or in its time.
        if (selector === null) break
        setups[`s${index}`] = { kind: SETUPS[cued.order % SETUPS.length] ?? "close", on: selector, pad: cued.order % 40 }
        cues.push({ _tag: "Cut", ...base, duration: cued.pick % 2 === 0 ? 0 : cued.length, setup: `s${index}` })
        break
      }
      case "Restyle": {
        // A look of one part's fill and opacity, or none, the drawing's own paint.
        if (selector !== null && cued.order % 4 !== 3) looks[`k${index}`] = { rules: [{ select: selector, set: { fill: TONES[cued.pick % TONES.length] ?? "accent", opacity: 0.3 + (cued.order % 7) / 10 } }] }
        cues.push({ _tag: "Restyle", ...base, look: looks[`k${index}`] === undefined ? null : `k${index}` })
        break
      }
    }
  }
  return { score: Score.make(module.type.name, start.model, cues, { words: WORDS, duration: DURATION, poses, looks, setups }), landsOn }
}

const EPSILON = 1e-6

/** How long a change is, at the least, to be at rest just before its end: 0.6 ms before it, cubic-out is 1 - 2.7e-8 of its way. */
const REST = 200

/** Each id a picture draws more than once. */
const twice = (picture: Mark.Picture): ReadonlyArray<string> => {
  const seen = new Set<string>()
  return picture.marks.flatMap((mark) => (seen.has(mark.id) ? [mark.id] : (seen.add(mark.id), [])))
}

const isNear = (a: Mark.Box, b: Mark.Box, by = 1e-3): boolean =>
  Math.abs(a.x - b.x) <= by && Math.abs(a.y - b.y) <= by && Math.abs(a.width - b.width) <= by && Math.abs(a.height - b.height) <= by

/** Each mark of `of` the frame doesn't draw where `of` draws it. */
const restsOn = (frame: Mark.Picture, of: Mark.Picture): ReadonlyArray<string> => {
  const drawn = new Map(frame.marks.map((mark) => [mark.id, mark]))
  return of.marks.flatMap((mark) => {
    const there = drawn.get(mark.id)
    return there !== undefined && isNear(Mark.bounds(there), Mark.bounds(mark)) ? [] : [mark.id]
  })
}

/** The time a change's anchor says, where it is a word of the line or the cue before: when the change starts, or ends where it lands. */
const anchored = (timeline: Score.Timeline, change: Score.Change): number | undefined => {
  const at = change.cue.at
  const of = (anchor: Cue.Anchor): number | undefined => {
    const by = anchor.delay ?? 0
    if ("line" in anchor) {
      const word = WORDS[LINE]?.find(([said]) => said === anchor.word)
      return word === undefined ? undefined : word[1] + by
    }
    if ("after" in anchor) {
      const before = timeline.changes.find((each) => each.cue.id === anchor.after)
      return before === undefined ? undefined : before.end + by
    }
    if ("max" in anchor) {
      const each = anchor.max.map(of)
      return each.some((time) => time === undefined) ? undefined : Math.max(...each.map((time) => time ?? 0)) + by
    }
    return anchor.ms + by
  }
  return "ms" in at ? undefined : of(at)
}

/**
 * A path flattened finely, by itself, on the page: its pieces, each from a point to the next with the length of the
 * line before it, a move to a new start making none.
 */
const flattened = (mark: Mark.Mark): ReadonlyArray<readonly [Mark.Point, Mark.Point, number]> => {
  if (mark.shape.type !== "path") return []
  const pieces: Array<readonly [Mark.Point, Mark.Point, number]> = []
  let run = 0
  let [x, y, startX, startY] = [0, 0, 0, 0]
  const to = (nextX: number, nextY: number): void => {
    const a = Mark.place(mark, { x, y })
    const b = Mark.place(mark, { x: nextX, y: nextY })
    pieces.push([a, b, run])
    run += Math.hypot(b.x - a.x, b.y - a.y)
    ;[x, y] = [nextX, nextY]
  }
  for (const segment of mark.shape.segments) {
    if (segment[0] === "M") [x, y, startX, startY] = [segment[1], segment[2], segment[1], segment[2]]
    if (segment[0] === "L") to(segment[1], segment[2])
    if (segment[0] === "Z") to(startX, startY)
    if (segment[0] === "C") {
      const [, x1, y1, x2, y2, x3, y3] = segment
      const [x0, y0] = [x, y]
      for (let n = 1; n <= 256; n++) {
        const t = n / 256
        const u = 1 - t
        to(u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3)
      }
    }
  }
  return pieces
}

/**
 * How far a point is off a flattened line, and, of the places on it within half a pixel, how far the one nearest
 * `expected` along the line is from it: a closed line's end is also its start.
 */
const offAlong = (pieces: ReadonlyArray<readonly [Mark.Point, Mark.Point, number]>, point: Mark.Point, expected: number): readonly [off: number, far: number] => {
  let off = Infinity
  let far = Infinity
  for (const [a, b, before] of pieces) {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const long = Math.hypot(dx, dy)
    const t = long === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (long * long)))
    const here = Math.hypot(a.x + dx * t - point.x, a.y + dy * t - point.y)
    off = Math.min(off, here)
    if (here <= 0.5) far = Math.min(far, Math.abs(before + long * t - expected))
  }
  return [off, far]
}

/** Each law's breaks over a resolved score's frames. */
export const lawsOf = (timeline: Score.Timeline, built: Built): Readonly<Record<string, ReadonlyArray<string>>> => {
  const times = Score.times(timeline, FPS)
  const frames = times.map((ms) => Score.frame(timeline, ms))
  const within = (change: Score.Change) => times.filter((ms) => ms > change.start + Score.TIE && ms < change.end - Score.TIE)
  const shown = (ms: number) => frames[times.indexOf(ms)] ?? Score.frame(timeline, ms)
  const first = (found: ReadonlyArray<string>) => [...new Set(found)].slice(0, 4)
  const backward = [...times].reverse().map((ms) => JSON.stringify(Score.frame(timeline, ms))).reverse()
  // A change's first frame, and its last before its end, at rest where the change is long enough to ease into it.
  const ends = (change: Score.Change) => [Score.frame(timeline, change.start).picture, change.end - change.start >= REST ? Score.frame(timeline, change.end - 0.6).picture : undefined] as const
  const visible = (mark: Mark.Mark) => (mark.opacity ?? 1) > EPSILON && (mark.trace ?? 1) > EPSILON
  const own = (id: string) => !/:(was|now)$/.test(id)
  return {
    "seek is replay": first(frames.flatMap((frame, at) => (JSON.stringify(frame) === backward[at] ? [] : [`${frame.ms}`]))),
    "on the word": first(timeline.changes.flatMap((change) => {
      const expected = anchored(timeline, change)
      const actual = change.cue.align === "lands" ? change.end : change.start
      return expected === undefined || Math.abs(Math.max(0, expected) - actual) <= Score.TIE ? [] : [`${change.cue.id} at ${actual}, not ${expected}`]
    })),
    "vary rests": first(timeline.changes.filter((change) => (change.cue._tag === "Vary" || change.cue._tag === "Pose") && change.end - change.start > 2 * Score.TIE).flatMap((change) => {
      const [start, end] = ends(change)
      return [...restsOn(start, change.before.picture).map((id) => `${change.cue.id} starts off ${id}`), ...(end === undefined ? [] : restsOn(end, change.after.picture).map((id) => `${change.cue.id} rests off ${id}`))]
    })),
    "keyed": first(timeline.changes.filter((change) => change.cue._tag === "Vary" || change.cue._tag === "Pose").flatMap((change) => {
      const both = change.before.picture.marks.map((mark) => mark.id).filter((id) => change.after.picture.marks.some((mark) => mark.id === id))
      return within(change).flatMap((ms) => {
        const frame = shown(ms).picture
        return [...twice(frame).map((id) => `${ms}: ${id} twice`), ...both.filter((id) => !frame.marks.some((mark) => mark.id === id)).map((id) => `${ms}: ${id} gone`)]
      })
    })),
    "arrives in stage": first(timeline.changes.filter((change) => change.cue._tag === "Edit" && !("order" in change.cue && change.cue.order !== undefined)).flatMap((change) => {
      const before = new Set(change.before.picture.marks.map((mark) => mark.id))
      const after = new Set(change.after.picture.marks.map((mark) => mark.id))
      // A mark only the drawing after has, which the motion pairs with a mark of its row that goes, is that mark
      // staying under its new id, drawn where it was until it moves: a bar that turns into a line's point.
      const paired = new Set(Motion.plan(change.before.picture, change.after.picture, Motion.TRANSITION).tracks.flatMap((track) => (track.kind === "stays" && !before.has(track.to.id) ? [track.to.id] : [])))
      return within(change).flatMap((ms) => {
        const marks = shown(ms).picture.marks.filter((mark) => own(mark.id) && visible(mark))
        const coming = marks.filter((mark) => !before.has(mark.id) && !paired.has(mark.id))
        const going = marks.filter((mark) => !after.has(mark.id))
        return coming.length > 0 && going.length > 0 ? [`${ms}: ${coming[0]?.id} with ${going[0]?.id}`] : []
      })
    })),
    "keeps its part": first(timeline.changes.filter((change) => change.cue._tag === "Follow").flatMap((change) => {
      const on = change.cue._tag === "Follow" ? change.cue.on : []
      return within(change).flatMap((ms) => {
        const frame = shown(ms)
        const marks = Selector.marks(frame.picture, on, timeline.parts(Score.at(timeline, ms).moment.model))
        const view = frame.view
        return marks.flatMap((mark) => {
          const box = Mark.bounds(mark)
          const inside = box.x >= view.x - 0.5 && box.y >= view.y - 0.5 && box.x + box.width <= view.x + view.width + 0.5 && box.y + box.height <= view.y + view.height + 0.5
          return inside ? [] : [`${ms}: ${mark.id}`]
        })
      })
    })),
    "a drag lands": first(timeline.changes.filter((change) => change.cue._tag === "Drag").flatMap((change) => {
      const expected = built.landsOn.get(change.index)
      const [, end] = ends(change)
      const misses = timeline.problems.some((problem) => problem.code === "cue-drag-misses" && problem.path === `/cues/${change.index}/to`)
      return [
        ...(Motion.same(json(change.after.model), json(expected)) ? [] : [`${change.cue.id} leaves another state`]),
        ...(misses || end === undefined ? [] : restsOn(end, change.after.picture).map((id) => `${change.cue.id} rests off ${id}`))
      ]
    })),
    "repaints in place": first(timeline.changes.filter((change) => change.cue._tag === "Restyle").flatMap((change) => {
      const boxes = new Map(change.before.picture.marks.map((mark) => [mark.id, Mark.bounds(mark)]))
      return within(change).flatMap((ms) => shown(ms).picture.marks.flatMap((mark) => {
        const was = boxes.get(mark.id)
        return was === undefined ? [`${ms}: ${mark.id} comes`] : isNear(Mark.bounds(mark), was, 0.5) ? [] : [`${ms}: ${mark.id} moves`]
      }))
    })),
    "rides its line": first(frames.filter((_, at) => at % 3 === 0).flatMap((frame) =>
      frame.picture.marks.filter((mark) => mark.shape.type === "path" && Mark.length(mark) > 1).slice(0, 6).flatMap((mark) => {
        const pieces = flattened(mark)
        const last = pieces[pieces.length - 1]
        const total = last === undefined ? 0 : last[2] + Math.hypot(last[1].x - last[0].x, last[1].y - last[0].y)
        return [0, 0.25, 0.5, 0.75, 1].flatMap((share) => {
          const [off, far] = offAlong(pieces, Mark.along(mark, share), share * total)
          // The line's own pieces are chords of its curves, so a point is as far along as its share within a hundredth of the length.
          return off <= 0.5 && far <= 0.5 + total / 100 ? [] : [`${frame.ms}: ${mark.id} at ${share} is ${off.toFixed(2)} off, ${far.toFixed(1)} from ${(share * total).toFixed(1)} of ${total.toFixed(1)}`]
        })
      })
    ))
  }
}

export const SCORE_LAWS = ["seek is replay", "on the word", "vary rests", "keyed", "arrives in stage", "keeps its part", "a drag lands", "repaints in place", "rides its line"] as const

