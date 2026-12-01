import { describe, expect, it, vi } from "@effect/vitest"
import { Schema } from "effect"
import { readdirSync, readFileSync } from "node:fs"
import { Mark, Motion, Paint, Picture, Svg } from "effect-diagram"
import { EXAMPLES, Ptr } from "effect-diagram/examples"
import { TestStates } from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types"
import { DRAGGED, MODELS, SEEDS } from "./states.ts"

// Motion is in the core: a page blends two pictures from the root entry, with nothing of the drag entry.

const square = (id: string, x: number): Mark.Mark => ({ id, role: "node", of: [], shape: { type: "box", x, y: 0, width: 10, height: 10 } })

const picture = (...marks: ReadonlyArray<Mark.Mark>): Mark.Picture => ({ title: "Squares", width: 200, height: 10, marks })

const LINEAR: Motion.Transition = { duration: 100, easing: "linear" }

describe("Motion from the root entry", () => {
  it("moves a mark that stays, fades in one that comes and fades out one that goes", () => {
    const plan = Motion.plan(picture(square("a", 0), square("b", 50)), picture(square("a", 60), square("c", 100)), LINEAR)
    const frame = Motion.frame(plan, 0.25)
    // Linear, so a quarter of the time is a quarter of the way: a goes from 0 to 60 and is at 15. c is a
    // quarter in and b three quarters out. The new picture's marks come first, then the one that goes.
    expect(frame.marks.map((mark) => mark.id)).toEqual(["a", "c", "b"])
    expect(frame.marks.map((mark) => (mark.shape.type === "box" ? mark.shape.x : undefined))).toEqual([15, 100, 50])
    expect(frame.marks.map((mark) => mark.opacity)).toEqual([undefined, 0.25, 0.75])
    expect(Motion.frame(plan, 1)).toBe(plan.to)
  })

  it("holds an easing at its ends outside its time", () => {
    expect([Motion.ease("linear", -0.5), Motion.ease("linear", 1.5), Motion.ease("cubic-out", 2)]).toEqual([0, 1, 1])
  })

  it("says how far past its ends an easing goes, as a share of the way: nothing for one that keeps between them", () => {
    /** The farthest an easing is past 0 or 1 at a hundred thousand and one shares of its time. */
    const sampled = (easing: Motion.Easing): number =>
      Math.max(0, ...Array.from({ length: 100_001 }, (_, at) => Motion.ease(easing, at / 100_000)).map((eased) => Math.max(eased - 1, -eased)))
    expect([Motion.overshoot("linear"), Motion.overshoot("cubic-out")]).toEqual([0, 0])
    // Elastic-out swings past the end by about three eighths of the way, at 0.13 of its time.
    const back: ReadonlyArray<Motion.Easing> = [
      "elastic-out",
      // easeOutBack, past 1, and easeInBack, under 0, as CSS writes them.
      { kind: "bezier", x1: 0.34, y1: 1.56, x2: 0.64, y2: 1 },
      { kind: "bezier", x1: 0.36, y1: 0, x2: 0.66, y2: -0.56 }
    ]
    for (const easing of back) {
      expect(Motion.overshoot(easing)).toBeGreaterThan(sampled(easing) - 1e-12)
      expect(Motion.overshoot(easing)).toBeLessThan(sampled(easing) + 1e-6)
    }
    expect(Motion.overshoot("elastic-out")).toBeCloseTo(0.3725, 4)
    // A line through points goes farthest at a point, and a Bézier whose handles keep between 0 and 1 goes nowhere past.
    expect(Motion.overshoot({ kind: "points", values: [0, 1.25, -0.1, 1] })).toBe(0.25)
    expect(Motion.overshoot({ kind: "bezier", x1: 0.3, y1: 0, x2: 0.7, y2: 1 })).toBe(0)
  })

  it("draws no mark that goes once the eased time is all gone, though the time isn't", () => {
    // Cubic-out at 0.999999 is 1 - 0.000001³, and 1 - 1e-18 is 1 in a double.
    const plan = Motion.plan(picture(square("a", 0), square("b", 50)), picture(square("a", 60)), { duration: 100, easing: "cubic-out" })
    expect(Motion.ease("cubic-out", 0.999999)).toBe(1)
    expect(Motion.frame(plan, 0.999999).marks.map((mark) => mark.id)).toEqual(["a"])
  })
})

// ------------------------------------------------------------------------------------------- a track's own time

const xOf = (frame: Mark.Picture, id: string): number | undefined => {
  const mark = frame.marks.find((each) => each.id === id)
  return mark?.shape.type === "box" ? mark.shape.x : undefined
}

const opacityOf = (frame: Mark.Picture, id: string): number | undefined => frame.marks.find((each) => each.id === id)?.opacity

describe("a track's own time", () => {
  it("moves a track only in its span, and by its own easing where it has one", () => {
    const plan = Motion.plan(picture(square("a", 0), square("b", 0)), picture(square("a", 100), square("b", 100)), LINEAR)
    const timed: Motion.Plan = {
      ...plan,
      tracks: plan.tracks.map((track) => (track.kind === "stays" && track.to.id === "a" ? { ...track, span: [0.5, 1] as const } : { ...track, easing: "cubic-out" as const }))
    }
    expect([xOf(Motion.frame(timed, 0.25), "a"), xOf(Motion.frame(timed, 0.75), "a")]).toEqual([0, 50])
    expect(xOf(Motion.frame(timed, 0.5), "b")).toBeCloseTo(100 * Motion.ease("cubic-out", 0.5), 5)
  })

  it("eases by a curve given as data: a Bézier as CSS draws it, or a line through points", () => {
    const cubicOut: Motion.Curve = { kind: "bezier", x1: 1 / 3, y1: 1, x2: 2 / 3, y2: 1 }
    for (const share of [0.1, 0.25, 0.5, 0.9]) expect(Motion.ease(cubicOut, share)).toBeCloseTo(Motion.ease("cubic-out", share), 6)
    expect([0, 0.25, 0.5, 1].map((share) => Motion.ease({ kind: "points", values: [0, 1, 1] }, share))).toEqual([0, 0.5, 1, 1])
    expect(Motion.cssEasing(cubicOut)).toBe("cubic-bezier(0.3333, 1, 0.6667, 1)")
    expect(Motion.cssEasing("cubic-out")).toBe(Motion.cssEasing(cubicOut))
    expect(Motion.cssEasing({ kind: "points", values: [0, 1, 1] })).toBe("linear(0, 1, 1)")
    expect(Motion.cssEasing("elastic-out")).toMatch(/^linear\((-?[\d.]+, ){40}1\)$/)
  })

  it("stages a plan: what goes leaves, then what stays moves, then what comes arrives", () => {
    const plan = Motion.staged(Motion.plan(picture(square("a", 0), square("b", 50)), picture(square("a", 60), square("c", 100)), LINEAR))
    expect(plan.tracks.map((track) => [track.kind, track.span])).toEqual([
      ["stays", [1 / 3, 2 / 3]],
      ["enters", [2 / 3, 1]],
      ["leaves", [0, 1 / 3]]
    ])
    const early = Motion.frame(plan, 1 / 6)
    expect([xOf(early, "a"), opacityOf(early, "c"), opacityOf(early, "b")]).toEqual([0, 0, 0.5])
    const middle = Motion.frame(plan, 0.5)
    expect(xOf(middle, "a")).toBeCloseTo(30, 9)
    expect([opacityOf(middle, "c"), middle.marks.some((mark) => mark.id === "b")]).toEqual([0, false])
    // With nothing going, what stays moves in the first half and what comes in the second.
    const twoStages = Motion.staged(Motion.plan(picture(square("a", 0)), picture(square("a", 60), square("c", 100)), LINEAR))
    expect(twoStages.tracks.map((track) => track.span)).toEqual([
      [0, 0.5],
      [0.5, 1]
    ])
  })

  it("staggers the parts it names one after another, each with its own parts, and may overlap them", () => {
    const from = picture(square("a", 0), square("a:label", 0), square("b", 0), square("c", 0))
    const to = picture(square("a", 100), square("a:label", 100), square("b", 100), square("c", 100))
    const plan = Motion.staggered(Motion.plan(from, to, LINEAR), ["a", "b"])
    expect(plan.tracks.map((track) => track.span)).toEqual([[0, 0.5], [0, 0.5], [0.5, 1], undefined])
    expect([0.25, 0.75].map((share) => [xOf(Motion.frame(plan, share), "a:label"), xOf(Motion.frame(plan, share), "b")])).toEqual([
      [50, 0],
      [100, 50]
    ])
    const overlapping = Motion.staggered(Motion.plan(from, to, LINEAR), ["a", "b", "c"], 0.5)
    expect(overlapping.tracks.map((track) => track.span)).toEqual([[0, 0.5], [0, 0.5], [0.25, 0.75], [0.5, 1]])
  })

  it("plays a plan with no time as the new picture at once, as a reader who asks for less motion sees it", () => {
    const plan = Motion.plan(picture(square("a", 0)), picture(square("a", 60)), LINEAR)
    expect(Motion.frame(Motion.instant(plan), 0)).toBe(plan.to)
    expect(Motion.instant(plan).transition).toEqual({ duration: 0, easing: "linear" })
  })

  it("keeps the larger picture's size until the time is up, so a part going is drawn where it was", () => {
    const tall: Mark.Picture = { title: "", width: 100, height: 200, marks: [square("a", 0), { ...square("b", 0), shape: { type: "box", x: 0, y: 180, width: 10, height: 10 } }] }
    const short: Mark.Picture = { title: "", width: 140, height: 50, marks: [square("a", 0)] }
    const frame = Motion.frame(Motion.plan(tall, short, LINEAR), 0.5)
    expect([frame.width, frame.height]).toEqual([140, 200])
    expect(Motion.frame(Motion.plan(tall, short, LINEAR), 1)).toBe(short)
  })
})

// ------------------------------------------------------------------------------------------- words

describe("a part whose words change", () => {
  const labelled = (x: number, text: string, more: Partial<Mark.Mark> = {}): Mark.Mark => ({ ...square("a", x), words: Picture.words(text, { size: 12 }), ...more })
  const ids = (frame: Mark.Picture) => frame.marks.map((mark) => mark.id)
  const find = (frame: Mark.Picture, id: string): Mark.Mark => frame.marks.find((mark) => mark.id === id)!

  it("crossfades them over its shape: the shape blends with no words, the old fade out and the new fade in", () => {
    const plan = Motion.plan(picture(labelled(0, "Held")), picture(labelled(60, "Released")), LINEAR)
    const quarter = Motion.frame(plan, 0.25)
    expect(ids(quarter)).toEqual(["a", "a:was", "a:now"])
    expect(find(quarter, "a").words).toBeUndefined()
    expect(xOf(quarter, "a")).toBe(15)
    const [was, now] = [find(quarter, "a:was"), find(quarter, "a:now")]
    expect([was.words, was.opacity, now.words, now.opacity]).toEqual([plan.from.marks[0]?.words, 0.75, plan.to.marks[0]?.words, 0.25])
    // Each is words alone in the shape's box as it is at that share, part of nothing, and pressed by no one.
    for (const words of [was, now]) {
      expect(words.shape).toEqual({ type: "text", x: 15, y: 0, width: 10, height: 10 })
      expect([words.of, words.role, words.press, words.fill]).toEqual([[], "node", undefined, undefined])
    }
    expect(Motion.frame(plan, 1)).toBe(plan.to)
  })

  it("writes the words alone where the part writes them, in its tone", () => {
    const part = labelled(20, "Released", { ink: "accent", fill: "surface", press: true })
    const plan = Motion.plan(picture(labelled(20, "Held")), picture(part), LINEAR)
    const now = find(Motion.frame(plan, 0.5), "a:now")
    const text = (mark: Mark.Mark) => Paint.mark(mark).children.find((child) => typeof child !== "string" && "tag" in child && child.tag === "text")
    expect(text({ ...now, opacity: undefined })).toEqual(text(part))
  })

  it("leaves words that stay, a part the page draws its own card for, and a part held, as they were", () => {
    const moved = Motion.plan(picture(labelled(0, "Held")), picture(labelled(60, "Held")), LINEAR)
    expect(ids(Motion.frame(moved, 0.25))).toEqual(["a"])
    const card = Motion.plan(picture(labelled(0, "Held", { card: true })), picture(labelled(60, "Released", { card: true })), LINEAR)
    expect(ids(Motion.frame(card, 0.25))).toEqual(["a"])
    const held = Motion.plan(picture(labelled(0, "Held")), picture(labelled(60, "Released")), LINEAR)
    expect(Motion.frame(held, 0.25, "a").marks).toEqual(held.to.marks)
  })

  it("fades in words a part had none of, and holds an overshoot to the ends", () => {
    const plan = Motion.plan(picture(square("a", 0)), picture(labelled(0, "Released")), { duration: 100, easing: "elastic-out" })
    // Elastic-out is past 1 before its time is up: the new words are all in, and none fade out.
    const over = Motion.frame(plan, 0.2)
    expect(Motion.ease("elastic-out", 0.2)).toBeGreaterThan(1)
    expect([ids(over), find(over, "a:now").opacity]).toEqual([["a", "a:now"], 1])
  })
})

describe("a plan from a frame mid-crossfade", () => {
  it("draws each id once: words alone going from the frame take another id where the new crossfade takes theirs", () => {
    const words = (x: number, text: string): Mark.Mark => ({ ...square("a", x), words: Picture.words(text, { size: 12 }) })
    const first = Motion.plan(picture(words(0, "Held")), picture(words(60, "Released")), LINEAR)
    const mid = Motion.frame(first, 0.5)
    expect(mid.marks.map((mark) => mark.id)).toEqual(["a", "a:was", "a:now"])
    // A change of mind halfway: the plan starts from the frame on screen, as Play and Dragging start one.
    const second = Motion.plan(mid, picture(words(0, "Put back")), LINEAR)
    for (const share of [0, 0.25, 0.5, 0.75]) {
      const ids = Motion.frame(second, share).marks.map((mark) => mark.id)
      expect(new Set(ids).size).toBe(ids.length)
    }
    // The words on screen fade out from where they were, and the new fade in over the part.
    const quarter = Motion.frame(second, 0.25)
    const text = (mark: Mark.Mark | undefined) => mark?.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ")
    expect(quarter.marks.map((mark) => [text(mark), mark.opacity])).toEqual([
      [undefined, undefined],
      ["Put back", 0.25],
      ["Held", 0.375],
      ["Released", 0.375]
    ])
  })
})

// ------------------------------------------------------------------------------------------- the laws

// Motion is mainly for videos that agents make, checked a state at a time as stills, with nobody looking at the
// frames between. That holds only where the frames between any two states keep six laws (REDESIGN.md at f57f40e5a, "Drag and
// motion for every type"), tested here over random states of all 33 types and of dragology's examples:
// test/states.ts gives each type's documented examples, the package's own diagrams and random models drawn from its
// Schema, which a run edits by its own choices, keeping each state its type's check accepts; and it walks each
// example's drags for the states they reach.

/**
 * A run, as data, so a broken law shrinks to its fewest edits and its replay finds it again: the seed the other
 * choices come from (which state a type starts from, the easing, the parts a stagger names), shares of a plan's time
 * to draw frames at, beside 0, a half and 1, and the edits, each by its own choices, that make the first state from
 * the one it starts from, the second from the first and the third from the second.
 */
const Run = Schema.Struct({
  seed: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2_147_483_647 })),
  shares: Schema.Array(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))).check(Schema.isBetweenLength(1, 4)),
  edits: Schema.Tuple([
    Schema.Array(TestStates.Edit).check(Schema.isMaxLength(2)),
    Schema.Array(TestStates.Edit).check(Schema.isBetweenLength(1, 3)),
    Schema.Array(TestStates.Edit).check(Schema.isMaxLength(2))
  ])
})

/** An easing of each kind: the three by name, a Bézier whose handles may go past 0 and 1, and a line through points that may. */
const easingOf = (next: () => number): Motion.Easing => {
  const kind = Math.floor(next() * 5)
  if (kind === 3) return { kind: "bezier", x1: next(), y1: next() * 2 - 0.5, x2: next(), y2: next() * 2 - 0.5 }
  if (kind === 4) return { kind: "points", values: [0, ...Array.from({ length: 1 + Math.floor(next() * 4) }, () => next() * 1.6 - 0.3), 1] }
  return (["linear", "cubic-out", "elastic-out"] as const)[kind] ?? "linear"
}

const EPSILON = 1e-6

const roomOf = (picture: Mark.Picture): Mark.Box => ({ x: 0, y: 0, width: picture.width, height: picture.height })

const isInside = (box: Mark.Box, room: Mark.Box): boolean =>
  box.x >= room.x - EPSILON && box.y >= room.y - EPSILON && box.x + box.width <= room.x + room.width + EPSILON && box.y + box.height <= room.y + room.height + EPSILON

const isNear = (a: Mark.Box, b: Mark.Box): boolean =>
  Math.abs(a.x - b.x) <= EPSILON && Math.abs(a.y - b.y) <= EPSILON && Math.abs(a.width - b.width) <= EPSILON && Math.abs(a.height - b.height) <= EPSILON

const touches = (a: Mark.Box, b: Mark.Box): boolean => a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height

/** The box around boxes. */
const around = (boxes: ReadonlyArray<Mark.Box>): Mark.Box => {
  const [left, top] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))]
  return { x: left, y: top, width: Math.max(...boxes.map((box) => box.x + box.width)) - left, height: Math.max(...boxes.map((box) => box.y + box.height)) - top }
}

type Stays = Extract<Motion.Track, { kind: "stays" }>

/**
 * The track each mark of a plan's frames draws, by the mark's id: a part that stays under its own id and its words
 * alone under `:was` and `:now`, a part that comes under its id, and a part that goes under the id the plan gave it,
 * which may be one that another part's words alone would have had.
 */
const tracksOf = (plan: Motion.Plan): ReadonlyMap<string, Motion.Track> => {
  const tracks = new Map<string, Motion.Track>()
  for (const track of plan.tracks) {
    if (track.kind === "enters") tracks.set(track.to.id, track)
    if (track.kind === "stays") tracks.set(track.to.id, track).set(`${track.to.id}:was`, track).set(`${track.to.id}:now`, track)
  }
  for (const track of plan.tracks) if (track.kind === "leaves") tracks.set(track.from.id, track)
  return tracks
}

/** Where a part that stays is at a share of its way, as a frame blends it, two paths as curves of one make. */
const wayAt = (track: Stays, share: number): Mark.Box => Mark.bounds(Mark.lerp(track.from, track.to, share))

/** The box a track's part takes at each end it's in, with the picture it's in there: a part that stays as its frames blend it. */
const endsOf = (plan: Motion.Plan, track: Motion.Track): ReadonlyArray<readonly [Mark.Box, Mark.Picture]> =>
  track.kind === "stays"
    ? [[wayAt(track, 0), plan.from], [wayAt(track, 1), plan.to]]
    : track.kind === "enters" ? [[Mark.bounds(track.to), plan.to]] : [[Mark.bounds(track.from), plan.from]]

/** Each id a picture draws more than once. */
const twice = (picture: Mark.Picture): ReadonlyArray<string> => {
  const seen = new Set<string>()
  return picture.marks.flatMap((mark) => (seen.has(mark.id) ? [mark.id] : (seen.add(mark.id), [])))
}

/**
 * Stays inside: each mark of the frame that is inside its picture at each end it's in, and outside the frame grown by
 * how far the mark swings past its ends where its easing says it overshoots: the box it takes at that far a share of
 * its way, before its start and past its end.
 */
const outside = (plan: Motion.Plan, frame: Mark.Picture): ReadonlyArray<string> => {
  const tracks = tracksOf(plan)
  const swings = new Map<Motion.Easing, number>()
  return frame.marks.flatMap((mark) => {
    const track = tracks.get(mark.id)
    if (track === undefined || !endsOf(plan, track).every(([box, picture]) => isInside(box, roomOf(picture)))) return []
    const easing = track.easing ?? plan.transition.easing
    const swing = swings.get(easing) ?? Motion.overshoot(easing)
    swings.set(easing, swing)
    const room = track.kind === "stays" && swing > 0 ? around([roomOf(frame), wayAt(track, -swing), wayAt(track, 1 + swing)]) : roomOf(frame)
    return isInside(Mark.bounds(mark), room) ? [] : [mark.id]
  })
}

/** No double exposure: each mark of a frame that comes or has moved, drawn where a mark going is still drawn. */
const exposed = (plan: Motion.Plan, frame: Mark.Picture): ReadonlyArray<string> => {
  const tracks = tracksOf(plan)
  const isDrawn = (mark: Mark.Mark): boolean => (mark.opacity ?? 1) > EPSILON
  const going = frame.marks.filter((mark) => tracks.get(mark.id)?.kind === "leaves" && isDrawn(mark))
  const coming = frame.marks.filter((mark) => {
    const track = tracks.get(mark.id)
    if (track === undefined || track.kind === "leaves" || !isDrawn(mark)) return false
    if (track.kind === "enters" || mark.id === `${track.to.id}:now`) return true
    return mark.id === track.to.id && !isNear(Mark.bounds(mark), wayAt(track, 0))
  })
  return coming.flatMap((mark) => going.filter((gone) => touches(Mark.bounds(mark), Mark.bounds(gone))).map((gone) => `${mark.id} over ${gone.id}`))
}

/** Words rest: each mark of the frame whose words aren't as its part's are at one of its ends, at that end's scale. */
const resized = (plan: Motion.Plan, frame: Mark.Picture): ReadonlyArray<string> => {
  const tracks = tracksOf(plan)
  return frame.marks.flatMap((mark) => {
    const track = tracks.get(mark.id)
    if (mark.words === undefined) return []
    const ends = track === undefined ? [] : track.kind === "stays" ? [track.from, track.to] : [track.kind === "enters" ? track.to : track.from]
    return ends.some((end) => Motion.same(end.words, mark.words) && Motion.same(end.scale, mark.scale)) ? [] : [mark.id]
  })
}

/** What the work read of a clock or a random source, by name, each stubbed while it runs, and what the work gave. */
const unclocked = <A>(work: () => A): Readonly<{ result: A; reads: ReadonlyArray<string> }> => {
  const reads: Array<string> = []
  const spies = [
    vi.spyOn(Date, "now").mockImplementation(() => (reads.push("Date.now"), 0)),
    vi.spyOn(performance, "now").mockImplementation(() => (reads.push("performance.now"), 0)),
    vi.spyOn(Math, "random").mockImplementation(() => (reads.push("Math.random"), 0.5)),
    vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => (reads.push("crypto.getRandomValues"), array))
  ]
  try {
    return { result: work(), reads }
  } finally {
    for (const spy of spies) spy.mockRestore()
  }
}

/** The first few of a law's breaks. */
const first = (found: ReadonlyArray<string>): ReadonlyArray<string> => [...new Set(found)].slice(0, 4)

/** A plan's frames at each share, each with where it is: the plan's kind, the share, and the part held. */
const framesOf = (kind: string, plan: Motion.Plan, shares: ReadonlyArray<number>, held = ""): ReadonlyArray<readonly [string, Mark.Picture]> =>
  shares.map((share) => [`${kind} at ${share}${held === "" ? "" : `, ${held} held`}`, Motion.frame(plan, share, held)] as const)

const LAWS = ["one of each", "rest is a drawing", "stays inside", "no double exposure", "words rest", "no clock"] as const

/**
 * Each law's breaks between the first two of three states, each given as its drawing's draw, by the plan from one to
 * the other, staged, staggered and with a part held, and by a plan from one of its frames to the third, as a change
 * of mind starts one. With them, each id a state draws twice, which no blend can draw once.
 */
const lawsOf = (draws: ReadonlyArray<() => Mark.Picture>, run: typeof Run.Type, next: () => number): Readonly<Record<string, ReadonlyArray<string>>> => {
  const { result, reads } = unclocked(() => {
    const [a, b, c] = draws.map((draw) => draw())
    if (a === undefined || b === undefined || c === undefined) throw new Error("Three states are drawn")
    const transition: Motion.Transition = { duration: 100, easing: easingOf(next) }
    const shares = [0, ...run.shares, 0.5, 1]
    const plan = Motion.plan(a, b, transition)
    const staged = Motion.staged(plan)
    const parts = b.marks.map((mark) => mark.id)
    const pick = (): string => parts[Math.floor(next() * parts.length)] ?? ""
    const staggered = Motion.staggered(plan, Array.from({ length: 1 + Math.floor(next() * 3) }, pick), next())
    const again = Motion.plan(Motion.frame(plan, run.shares[0] ?? 0.5), c, transition)
    const plans: ReadonlyArray<readonly [string, Motion.Plan]> = [["plan", plan], ["staged", staged], ["staggered", staggered], ["again", again]]
    const frames = plans.flatMap(([kind, each]) => framesOf(kind, each, shares).map(([said, frame]) => [said, each, frame] as const))
    const rest = Motion.plan(a, a, transition)
    return {
      "each state draws each id once": first([a, b, c].flatMap(twice)),
      "one of each": first([...frames.map(([said, , frame]) => [said, frame] as const), ...framesOf("plan", plan, shares, pick())].flatMap(([said, frame]) => twice(frame).map((id) => `${said}: ${id}`))),
      "rest is a drawing": first([
        ...framesOf("a plan to the same picture", rest, shares).flatMap(([said, frame]) => (Motion.same(frame, a) ? [] : [said])),
        ...plans.slice(0, 3).flatMap(([kind, each]) => (Motion.same(Motion.frame(each, 1), b) ? [] : [`${kind} at 1`])),
        ...(Motion.same(Motion.frame(Motion.instant(plan), 0), b) ? [] : ["instant"])
      ]),
      "stays inside": first(frames.flatMap(([said, each, frame]) => outside(each, frame).map((id) => `${said}: ${id}`))),
      "no double exposure": first(framesOf("staged", staged, shares).flatMap(([said, frame]) => exposed(staged, frame).map((which) => `${said}: ${which}`))),
      "words rest": first(frames.flatMap(([said, each, frame]) => resized(each, frame).map((id) => `${said}: ${id}`)))
    }
  })
  return { ...result, "no clock": first(reads) }
}

/**
 * The core's files, which read no clock: all of src but the board's in a browser, which run the clock for a page:
 * the Effect UI presenter's (`ui`), and what any framework's board does in a browser (`internal/browser`), with the
 * PNG writer and the command line, which are no part of the core (`png`, `cli`);
 * a score's player, which plays on Effect's clock for a preview with no browser; and the testing bench, which times
 * operations in performance tests.
 */
const CORE = readdirSync(new URL("../src/", import.meta.url), { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".ts") && !/^(internal\/)?(foldkit|react|effect-ui|ui|png|cli)\/|^internal\/browser\/|^score\/Player\.ts$|^testing\/TestBench\.ts$/.test(file))

/** A read of a clock, of a random source or of a timer, the browser's or Effect's. */
const CLOCK = /\b(?:Date\.now|new Date\b|performance\.now|Math\.random|crypto\.(?:getRandomValues|randomUUID)|requestAnimationFrame|setTimeout|setInterval|Clock\.|Random\.|Effect\.sleep|Schedule\.)/

/** Each law's breaks, as `lawsOf` finds them, held to none. */
const keeps = (found: Readonly<Record<string, ReadonlyArray<string>>>): void => {
  expect(found["each state draws each id once"]).toEqual([])
  for (const law of LAWS) expect(found[law], law).toEqual([])
}

describe("the motion laws, over random states of every type and of dragology's examples", () => {
  const NAMES = [...SEEDS.keys()].sort()

  it("has states of each of the 33 types, random models of most, and more than one of each of dragology's 9 examples", () => {
    expect(NAMES).toHaveLength(33)
    // Of 24 random models of each type, with the fields that name a part naming one it holds, those its check accepts
    // and it draws with every number finite and within a billion pixels.
    expect([...MODELS.values()].reduce((sum, models) => sum + models.length, 0)).toBe(310)
    expect([...MODELS].filter(([, models]) => models.length === 0).map(([name]) => name)).toEqual(["architecture", "usecase"])
    expect(DRAGGED).toHaveLength(9)
    expect(DRAGGED.filter(({ states }) => states.length < 2).map(({ example }) => example.id)).toEqual([])
  })

  it("no clock: reads no clock, no random source and no timer anywhere in the core", () => {
    const reads = CORE.flatMap((file) => {
      const code = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")
      const found = CLOCK.exec(code)
      return found === null ? [] : [`${file}: ${found[0]}`]
    })
    expect(reads).toEqual([])
  })

  /** The laws between three states of a type a run edits from one of its examples or random models. */
  const keepsBetweenRandom = (name: string) => ({ run }: { run: typeof Run.Type }) => {
    const next = TestStates.random(run.seed)
    const seeds = [...(SEEDS.get(name) ?? []), ...(MODELS.get(name) ?? [])]
    const seed = seeds[Math.floor(next() * seeds.length)]
    if (seed === undefined) throw new Error(`No ${name} state reads and checks`)
    const start = TestStates.edits(seed, run.edits[0])
    const middle = TestStates.edits(start, run.edits[1])
    const states = [start, middle, TestStates.edits(middle, run.edits[2])]
    keeps(lawsOf(states.map((state) => () => state.type.draw(state.model)), run, next))
  }

  describe.each(NAMES)("%s", (name) => {
    it.prop("keeps the laws between random states, from its examples and its random models", { run: Run }, keepsBetweenRandom(name), { arbitrary: { runs: 10 } })
  })

  // The runs the lead replayed on 2026-11-25, by the seed of their token
  // [0,"3384494199232003",1,1,[30,1,2,1,1,1,1,1,1,4,2,1,1,1,0,0,0,1,0],"PropertyError"]: one picked a random packet whose
  // bit was 2.3e306 wide, drawn 1.6e307 across, and a field's edge halfway through a staged plan missed the room by a
  // double's rounding. A replay fails where its run passes, so the runs are made again from the seed, a number.
  it.prop("keeps the laws on the packet runs the lead replayed, one of a field 1.6e307 wide", { run: Run }, keepsBetweenRandom("packet"), {
    arbitrary: { runs: 10, seed: 3384494199232003 }
  })

  describe.each(DRAGGED.map(({ example, states }) => [example.id, example, states] as const))("dragology's %s", (_, example, states) => {
    it.prop("keeps the laws between states its drags reach", { run: Run }, ({ run }) => {
      const next = TestStates.random(run.seed)
      const draws = [0, 1, 2].map(() => states[Math.floor(next() * states.length)]).map((state) => () => example.draw(state))
      keeps(lawsOf(draws, run, next))
    }, { arbitrary: { runs: 10 } })
  })
})

// Motion between two drawings of a type: a flowchart widened, a node moved, a dial turned, a part held, and a part
// that comes or goes.
describe("Motion's plan", () => {
  const find = (picture: Mark.Picture, id: string): Mark.Mark => Picture.find(picture, id)!
  const exampleOf = (id: string) => EXAMPLES.find((example) => example.id === id)!
  const linear = { duration: 100, easing: "linear" } as const
  /** A flowchart as its type draws it. */
  const draw = (diagram: Flowchart.Model): Mark.Picture => Flowchart.type.draw(diagram)

  /** The diagram with a lane's column in a columns layout this much wider than the layout gives it. */
  const widened = (diagram: Flowchart.Model, lane: string, by: number): Flowchart.Model => {
    const layout = diagram.layout
    if (layout?.type !== "columns") throw new Error(`${diagram.title} is laid out in no columns`)
    return { ...diagram, layout: { ...layout, widths: { ...layout.widths, [lane]: (layout.widths?.[lane] ?? layout.width ?? 200) + by } } }
  }

  it("grows a widened column's node, moves what is right of it, and leaves what is left of it as it is", () => {
    const before = draw(Ptr.feeds)
    const after = draw(widened(Ptr.feeds, "system", 80))
    const half = Motion.frame(Motion.plan(before, after, linear), 0.5)
    const box = (picture: Mark.Picture, id: string) => Mark.bounds(find(picture, id))
    // The wider node is half way to its new width, and its label's box with it.
    expect(box(half, "node:ptr").width).toBeCloseTo(box(before, "node:ptr").width + 40, 5)
    expect(box(half, "node:ptr:label").width).toBeCloseTo(box(before, "node:ptr:label").width + 40, 5)
    // What is right of it, and the line out of it, are half way across.
    expect(box(half, "node:site").x).toBeCloseTo(box(before, "node:site").x + 40, 5)
    expect(box(half, "edge:ptr>site").x).toBeCloseTo(box(before, "edge:ptr>site").x + 40, 5)
    // What is left of it is the new picture's own mark.
    expect(find(half, "node:files")).toBe(find(after, "node:files"))
    expect(find(half, "edge:files>ptr")).toBe(find(after, "edge:files>ptr"))
  })

  /** Feeds pinned where the columns put it, and the same with one node moved 60 down. */
  const pinnedMove = () => {
    const picture = draw(Ptr.feeds)
    const at = Object.fromEntries(Ptr.feeds.nodes.map((node) => [node.id, Mark.middle(Picture.find(picture, `node:${node.id}`)!)]))
    const pinned = (to: Readonly<Record<string, Mark.Point>>): Flowchart.Model => ({ ...Ptr.feeds, layout: { type: "pinned", at: to, node: { width: 200, height: 52 } } })
    return [draw(pinned(at)), draw(pinned({ ...at, files: { x: at["files"]!.x, y: at["files"]!.y + 60 } }))] as const
  }

  it("bends a line with the node it joins", () => {
    const [before, after] = pinnedMove()
    const plan = Motion.plan(before, after, linear)
    const line = (picture: Mark.Picture) => find(picture, "edge:files>ptr")
    expect(line(Motion.frame(plan, 0)).shape).toEqual(line(before).shape)
    // Halfway, the line's start is halfway between where it was and where it goes.
    const start = (mark: Mark.Mark) => (mark.shape.type === "path" ? (mark.shape.segments[0] as readonly [string, number, number]) : undefined)
    const [, , y0] = start(line(before))!
    const [, , y1] = start(line(after))!
    expect(y1).not.toBe(y0)
    expect(start(line(Motion.frame(plan, 0.5)))![2]).toBeCloseTo((y0 + y1) / 2, 5)
  })

  it("turns the rotary dial's hand as an angle, and crossfades the readout's words", () => {
    const dial = exampleOf("rotary-dial")
    const before = dial.draw(dial.initial)
    const after = dial.draw({ ...(dial.initial as object), angle: 90 } as never)
    const plan = Motion.plan(before, after, linear)
    const angle = (picture: Mark.Picture): number => find(picture, "dial:hand").turn?.angle ?? 0
    expect(angle(after)).not.toBe(angle(before))
    expect(angle(Motion.frame(plan, 0.5))).toBeCloseTo((angle(before) + angle(after)) / 2, 5)
    // Words don't blend, so the readout's crossfade: its old words fade out and its new fade in, each in the
    // readout's fill, as marks of their own that are part of nothing.
    const words = (picture: Mark.Picture) => find(picture, "readout").words
    expect(words(after)).not.toEqual(words(before))
    const quarter = Motion.frame(plan, 0.25)
    const [was, now] = [find(quarter, "readout:was"), find(quarter, "readout:now")]
    expect(quarter.marks.map((mark) => mark.id).filter((id) => id.startsWith("readout"))).toEqual(["readout", "readout:was", "readout:now"])
    expect(words(quarter)).toBeUndefined()
    expect([was.words, was.opacity, now.words, now.opacity]).toEqual([words(before), 0.75, words(after), 0.25])
    for (const alone of [was, now]) expect([alone.fill, alone.of, alone.shape]).toEqual([find(before, "readout").fill, [], find(quarter, "readout").shape])
    expect(Motion.frame(plan, 1)).toBe(after)
  })

  it("draws a frame as the new picture, with each part that changes on its way there", () => {
    const [before, after] = pinnedMove()
    const plan = Motion.plan(before, after, linear)
    const half = Motion.frame(plan, 0.5)
    // The new picture's order.
    expect(half.marks.map((mark) => mark.id)).toEqual(after.marks.map((mark) => mark.id))
    // The node moved 60 down is 30 down, and a node that didn't move is the new picture's own mark.
    expect(Mark.middle(find(half, "node:files")).y).toBeCloseTo(Mark.middle(find(before, "node:files")).y + 30, 5)
    expect(find(half, "node:ptr")).toBe(find(after, "node:ptr"))
    // A part held is where the pointer has it, with its own parts. The line into it still bends on its way.
    const held = Motion.frame(plan, 0.5, "node:files")
    expect(find(held, "node:files")).toBe(find(after, "node:files"))
    expect(find(held, "node:files:label")).toBe(find(after, "node:files:label"))
    expect(find(held, "edge:files>ptr")).toEqual(find(half, "edge:files>ptr"))
    // The time up, the frame is the new picture itself.
    expect(Motion.frame(plan, 1)).toBe(after)
  })

  it("holds a part by its name, its own parts with it, and no part whose name only starts the same", () => {
    const box = (id: string, x: number): Mark.Mark => ({ id, role: "node", of: [], shape: { type: "box", x, y: 0, width: 10, height: 10 } })
    const before: Mark.Picture = { title: "", width: 100, height: 20, marks: [box("a", 0), box("ab", 20), box(":b", 40)] }
    const after: Mark.Picture = { title: "", width: 160, height: 30, marks: [box("a", 60), box("a:badge", 60), box("ab", 80), box(":b", 100)] }
    const plan = Motion.plan(before, after, linear)
    const x = (picture: Mark.Picture, id: string): number => Mark.bounds(find(picture, id)).x
    // The part held and the part of it that came in are the new picture's own. The rest is half way.
    const held = Motion.frame(plan, 0.5, "a")
    expect(find(held, "a")).toBe(find(after, "a"))
    expect(find(held, "a:badge")).toBe(find(after, "a:badge"))
    expect([x(held, "ab"), x(held, ":b")]).toEqual([50, 70])
    // With no part held every part moves, and the part that came in is half faded.
    const free = Motion.frame(plan, 0.5)
    expect([x(free, "a"), x(free, "ab"), x(free, ":b")]).toEqual([30, 50, 70])
    expect(find(free, "a:badge").opacity).toBe(0.5)
    // The frame is the larger of the two pictures' sizes until the time is up: here the new one's.
    expect([free.width, free.height]).toEqual([160, 30])
  })

  it("draws no part that goes while an easing that overshoots is past its end", () => {
    const box = (id: string): Mark.Mark => ({ id, role: "node", of: [], shape: { type: "box", x: 0, y: 0, width: 10, height: 10 } })
    const before: Mark.Picture = { title: "", width: 20, height: 20, marks: [box("stays"), box("goes")] }
    const after: Mark.Picture = { title: "", width: 20, height: 20, marks: [box("stays")] }
    const plan = Motion.plan(before, after, { duration: 100, easing: "elastic-out" })
    const shares = Array.from({ length: 20 }, (_, index) => index / 20)
    const past = shares.filter((share) => Motion.ease("elastic-out", share) >= 1)
    expect(past.length).toBeGreaterThan(0)
    expect(past.length).toBeLessThan(shares.length)
    for (const share of shares) {
      const goes = Motion.frame(plan, share).marks.find((mark) => mark.id === "goes")
      // Past the end the part is gone. Before it, its opacity is what is left of the way.
      if (past.includes(share)) expect(goes).toBeUndefined()
      else expect(goes?.opacity).toBeCloseTo(1 - Motion.ease("elastic-out", share), 10)
    }
  })

  it("fades in a part only the new picture has, and fades out one only the old has, drawn after the rest", () => {
    const bare = draw(Ptr.feeds)
    // A handle over each line's two ends, drawn after the diagram, as an editor draws the parts a reader drags.
    const handles = bare.marks.flatMap((mark): ReadonlyArray<Mark.Mark> => {
      if (mark.role !== "line") return []
      const { x, y, width, height } = Mark.bounds(mark)
      return [[x, y], [x + width, y + height]].map(([cx = 0, cy = 0], end) => ({
        id: `handle:${mark.id}:${end}`, role: "handle", of: [], shape: { type: "ellipse", cx, cy, rx: 12, ry: 12 }, fill: "accent", opacity: 0.35
      }))
    })
    const handled: Mark.Picture = { ...bare, marks: [...bare.marks, ...handles] }
    const own = handled.marks.filter((mark) => Picture.find(bare, mark.id) === undefined)
    expect(own.length).toBeGreaterThan(0)
    const faded = (marks: ReadonlyArray<Mark.Mark>, by: number) => marks.map((mark) => [mark.id, (mark.opacity ?? 1) * by])
    const shown = (marks: ReadonlyArray<Mark.Mark>) => marks.map((mark) => [mark.id, mark.opacity ?? 1])
    const coming = Motion.frame(Motion.plan(bare, handled, linear), 0.25)
    expect(coming.marks.map((mark) => mark.id)).toEqual(handled.marks.map((mark) => mark.id))
    expect(shown(coming.marks.filter((mark) => own.includes(find(handled, mark.id))))).toEqual(faded(own, 0.25))
    const going = Motion.frame(Motion.plan(handled, bare, linear), 0.25)
    expect(going.marks.slice(0, bare.marks.length).map((mark) => mark.id)).toEqual(bare.marks.map((mark) => mark.id))
    expect(shown(going.marks.slice(bare.marks.length))).toEqual(faded(own, 0.75))
  })
})

// ------------------------------------------------------------------------------------------- marks matched by row

// A mark may name the data row it draws (REWRITE.md at f57f40e5a, step 4, item 20, and "More for video", idea 5), so a plan from
// one kind of chart to another pairs a mark that leaves with one that enters of the same row, after ids match, and a
// bar becomes its own wedge.

const ROWS = ["Dogs", "Cats", "Rats", "Bats"] as const
const VALUES = [40, 30, 20, 10] as const

/** A bar chart's bar of a row, or of none. */
const bar = (at: number, row?: string): Mark.Mark => ({
  id: `bar:${at}`,
  role: "bar",
  of: ["series", 0, "values", at],
  ...(row === undefined ? {} : { row }),
  shape: { type: "box", x: 20 + at * 30, y: 100 - (VALUES[at] ?? 0), width: 20, height: VALUES[at] ?? 0 },
  fill: "accent"
})

/** A pie's wedge of a row, or of none: from the middle out to the rim and back, its angles by the rows' shares. */
const wedge = (at: number, row?: string): Mark.Mark => {
  const turn = (share: number): readonly [number, number] => [50 + 40 * Math.sin(2 * Math.PI * share), 50 - 40 * Math.cos(2 * Math.PI * share)]
  const start = VALUES.slice(0, at).reduce((sum, value) => sum + value, 0) / 100
  const [x0, y0] = turn(start)
  const [x1, y1] = turn(start + (VALUES[at] ?? 0) / 100)
  return {
    id: `slice:${at}`,
    role: "slice",
    of: ["slices", at],
    ...(row === undefined ? {} : { row }),
    shape: { type: "path", segments: [["M", 50, 50], ["L", x0, y0], ["L", x1, y1], ["Z"]] },
    fill: "accent"
  }
}

/** A row's words, as a chart writes a bar's value or a wedge's share beside it. */
const said = (id: string, row: string, x: number): Mark.Mark => ({ id, role: "label", of: [], row, shape: { type: "text", x, y: 0, width: 40, height: 14 }, words: Picture.words(row, { size: 12 }) })

const kinds = (plan: Motion.Plan): ReadonlyArray<string> => plan.tracks.map((track) => track.kind)

/** Each track's ends by id, old then new, with the old mark's row: "bar:0 > slice:0", or one end alone. */
const ends = (plan: Motion.Plan): ReadonlyArray<string> =>
  plan.tracks.map((track) => (track.kind === "stays" ? `${track.from.row ?? "-"} ${track.from.shape.type} > ${track.to.id}` : track.kind === "enters" ? `> ${track.to.id}` : `${track.from.id} >`))

const BARS = picture(...ROWS.map((row, at) => bar(at, row)))
const PIE = picture(...ROWS.map((row, at) => wedge(at, row)))

describe("marks matched by row", () => {
  it("pairs a bar that leaves with the wedge of its row that enters, as one staying track: four rows, four tracks", () => {
    const plan = Motion.plan(BARS, PIE, LINEAR)
    expect(kinds(plan)).toEqual(["stays", "stays", "stays", "stays"])
    expect(ends(plan)).toEqual(["Dogs box > slice:0", "Cats box > slice:1", "Rats box > slice:2", "Bats box > slice:3"])
    // The bar goes under its wedge's id, so a frame draws each id once, and a presenter keeps one part on screen.
    for (const track of plan.tracks) expect(track.kind === "stays" && track.from.id === track.to.id && track.isChanged).toBe(true)
    const half = Motion.frame(plan, 0.5)
    expect(half.marks.map((mark) => mark.id)).toEqual(PIE.marks.map((mark) => mark.id))
    expect(half.marks.map((mark) => mark.opacity)).toEqual([undefined, undefined, undefined, undefined])
    expect(half.marks).not.toEqual(PIE.marks)
    expect(Motion.frame(plan, 1)).toBe(PIE)
    // And back: each wedge becomes its own bar.
    expect(ends(Motion.plan(PIE, BARS, LINEAR))).toEqual(["Dogs path > bar:0", "Cats path > bar:1", "Rats path > bar:2", "Bats path > bar:3"])
  })

  it("plans marks without rows as before, by id alone: a bar and a wedge of no row leave and enter", () => {
    const bars = picture(...ROWS.map((_, at) => bar(at)))
    const pie = picture(...ROWS.map((_, at) => wedge(at)))
    const plan = Motion.plan(bars, pie, LINEAR)
    expect(ends(plan)).toEqual(["> slice:0", "> slice:1", "> slice:2", "> slice:3", "bar:0 >", "bar:1 >", "bar:2 >", "bar:3 >"])
    expect(plan.tracks.flatMap((track) => (track.kind === "leaves" ? [track.from] : []))).toEqual(bars.marks)
    // A row on one side alone pairs nothing.
    expect(kinds(Motion.plan(BARS, pie, LINEAR))).toEqual(kinds(plan))
    expect(kinds(Motion.plan(bars, PIE, LINEAR))).toEqual(kinds(plan))
  })

  it("matches ids first: a mark that keeps its id stays as itself, whatever its row, and takes no other mark of its row", () => {
    // Bar 0 is in both, of another row in each, and Cats' bar 1 turns into Cats' wedge.
    const from = picture(bar(0, "Dogs"), bar(1, "Cats"))
    const to = picture(bar(0, "Cats"), wedge(1, "Cats"))
    expect(ends(Motion.plan(from, to, LINEAR))).toEqual(["Dogs box > bar:0", "Cats box > slice:1"])
    // Bar 0 stays by its id, so no wedge of Dogs takes it.
    expect(ends(Motion.plan(from, picture(bar(0, "Cats"), wedge(0, "Dogs")), LINEAR))).toEqual(["Dogs box > bar:0", "> slice:0", "bar:1 >"])
  })

  it("pairs a row's marks in the order each picture draws them, where a row has more than one, and the rest enter or leave", () => {
    // Dogs' bar and its value's words leave, and Dogs' wedge enters: the bar, first, pairs, and the words leave.
    const from = picture(bar(0, "Dogs"), said("value:0", "Dogs", 20))
    expect(ends(Motion.plan(from, picture(wedge(0, "Dogs")), LINEAR))).toEqual(["Dogs box > slice:0", "value:0 >"])
    // With its share's words after the wedge, the words pair with the words.
    expect(ends(Motion.plan(from, picture(wedge(0, "Dogs"), said("share:0", "Dogs", 60)), LINEAR))).toEqual(["Dogs box > slice:0", "Dogs text > share:0"])
    // Two wedges of one row and one bar: the first wedge takes the bar, and the second enters.
    expect(ends(Motion.plan(picture(bar(0, "Dogs")), picture(wedge(0, "Dogs"), wedge(1, "Dogs")), LINEAR))).toEqual(["Dogs box > slice:0", "> slice:1"])
    // A row may be any name, one every object has a key of too, whether or not the old picture draws it.
    expect(ends(Motion.plan(picture(bar(0, "constructor"), bar(1, "__proto__")), picture(wedge(0, "constructor"), wedge(1, "__proto__")), LINEAR))).toEqual(["constructor box > slice:0", "__proto__ box > slice:1"])
    expect(ends(Motion.plan(picture(bar(0, "Dogs")), picture(wedge(0, "toString")), LINEAR))).toEqual(["> slice:0", "bar:0 >"])
  })

  it("keeps a row out of the drawing: a picture's SVG is the same with rows as without, and its Schema keeps them", () => {
    const bare = picture(...ROWS.map((_, at) => wedge(at)))
    expect(Svg.render(PIE)).toBe(Svg.render(bare))
    expect(PIE.marks.map((mark) => Schema.decodeUnknownSync(Mark.Mark)(mark, { onExcessProperty: "error" }))).toEqual(PIE.marks)
  })
})
