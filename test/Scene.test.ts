/**
 * A scene: tracks on one stage, each a fold over its own cues, resolved into one plan and read at any time. The
 * resolve's anchors and problems on a toy track of numbers; each of the four tracks the library ships, the act track
 * against REPORT-3's calls of Seek and the model track against the score itself; and properties over random scenes:
 * a frame is the same in any order, `reach` is where a frame-by-frame diff finds two plans differ, and every overlap
 * on a track is a problem.
 */
import { describe, expect, it } from "@effect/vitest"
import { JsonPatch, Predicate, Schema } from "effect"
import type { Mark, Problem } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { type Cue, Score } from "effect-diagram/score"
import { ActTrack, CameraTrack, ModelTrack, PageTrack, Scene, Track } from "effect-diagram/score/scene"
import { Seek } from "effect-diagram/score/seek"
import { Flowchart } from "effect-diagram/types"

// A toy track: a number that walks to each cue's `to` at 10 ms a unit, so a cue's length is known only from the number
// before it, and holds there for the cue's `hold`.
type Walk = Track.Timed & Readonly<{ to: number; hold?: number | undefined }>
const WalkCue = Schema.Struct({ ...Track.fields, to: Schema.Finite, hold: Schema.optional(Schema.Finite) })
const walk: Track.Track<number, Walk> = {
  decode: Track.decoder(WalkCue),
  start: 0,
  length: (from, cue) => ({ lead: Math.abs(cue.to - from) * 10, tail: cue.hold ?? 0 }),
  apply: (_from, cue) => ({ to: cue.to, problems: [] }),
  at: (step, ms) =>
    ms >= step.span.lands || step.span.lands <= step.span.start ? step.to : step.from + ((step.to - step.from) * Math.max(0, ms - step.span.start)) / (step.span.lands - step.span.start),
  rests: (step) => (step.span.lands <= step.span.start ? -Infinity : step.span.lands)
}

const WORDS: Cue.Words = { L01: ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"].map((word, at) => [word, 100 + at * 300, 300 + at * 300] as [string, number, number]) }
const json = (value: unknown): Schema.Json => JSON.parse(JSON.stringify(value))
const decodeScene = Schema.decodeUnknownSync(Scene.Scene)
const codes = (plan: Scene.Plan) => plan.problems.map((problem) => [problem.code, problem.path])
const spansOf = (plan: Scene.Plan, staff = 0) => plan.played[staff]?.steps.map((step) => [step.index, step.span.start, step.span.lands, step.span.end])

describe("a scene resolved", () => {
  it("anchors each cue as a score does, and takes its length from the state its track is in", () => {
    const scene: Scene.Scene = {
      words: WORDS,
      tracks: [{
        name: "walk",
        cues: [
          { id: "a", at: { ms: 0 }, to: 10 },
          { id: "b", at: { line: "L01", word: "two" }, align: "lands", to: 5 },
          { at: { after: "b", delay: 100 }, to: 8 },
          { at: { max: [{ ms: 200 }, { line: "L01", word: "three" }] }, to: 8, hold: 50 },
          { at: { line: "L01" }, align: "lands", to: 7, hold: 0 }
        ]
      }]
    }
    const plan = Scene.resolve(scene, { tracks: { walk } })
    // The last lands on L01's start, 10 ms after it starts walking from 8: long before the one before it has held.
    expect(codes(plan)).toEqual([["scene-overlap", "/tracks/0/cues/4/at"]])
    expect(spansOf(plan)).toEqual([[0, 0, 100, 100], [1, 350, 400, 400], [2, 500, 530, 530], [3, 700, 700, 750]])
    expect([50, 200, 375, 515, 1000].map((ms) => Scene.frame(plan, ms).walk)).toEqual([5, 10, 7.5, 6.5, 8])
    expect(plan.duration).toBe(750)
  })

  it("makes a cue that starts before the one before it on its track has ended a problem, whose fix anchors it after that one", () => {
    const scene: Scene.Scene = { tracks: [{ name: "walk", cues: [{ id: "a", at: { ms: 0 }, to: 10, hold: 100 }, { at: { ms: 150 }, to: 0 }] }] }
    const plan = Scene.resolve(scene, { tracks: { walk } })
    expect(plan.problems).toHaveLength(1)
    const [overlap] = plan.problems
    expect(overlap?.code).toBe("scene-overlap")
    expect(overlap?.change).toEqual({ op: "replace", path: "/tracks/0/cues/1/at", value: { max: [{ ms: 150 }, { after: "a" }] } })
    // The cue cut short stays as it was; the one that would cut it is left out.
    expect(spansOf(plan)).toEqual([[0, 0, 100, 200]])
    const fixed = decodeScene(JsonPatch.apply(overlap?.change === undefined ? [] : [overlap.change], json(scene)))
    const again = Scene.resolve(fixed, { tracks: { walk } })
    expect(again.problems).toEqual([])
    expect(spansOf(again)).toEqual([[0, 0, 100, 200], [1, 200, 300, 300]])
  })

  it("keeps the span a track places a cue at itself, and finds the marks a line's words put at its start and end", () => {
    // Each cue started on the next tenth of a second, as a film puts a touch on a frame.
    const framed: Track.Track<number, Walk> = {
      ...walk,
      apply: (_from, cue, span) => {
        const start = Math.ceil(span.start / 100) * 100
        return { to: cue.to, problems: [], span: { start, lands: start + span.lands - span.start, end: start + span.end - span.start } }
      }
    }
    const words: Cue.Words = { L01: [["^", 50, 50], ["one", 120, 300], ["$", 420, 420]] }
    const cues = [{ at: { line: "L01" }, to: 2 }, { at: { line: "L01", word: "$" }, to: 2, hold: 10 }, { at: { ms: 505 }, to: 1 }]
    const plan = Scene.resolve({ words, tracks: [{ name: "framed", cues }] }, { tracks: { framed } })
    // The last would start at 505, before the one before it has held until 510; it starts at 600, after.
    expect(plan.problems).toEqual([])
    expect(spansOf(plan)).toEqual([[0, 100, 120, 120], [1, 500, 500, 510], [2, 600, 610, 610]])
  })

  it("never throws, and names what it can't place: an after on no cue, a word not said, a track it wasn't given, a cue its track can't read, cues and staves that wait on each other", () => {
    const scene: Scene.Scene = {
      words: WORDS,
      tracks: [
        { name: "walk", cues: [{ id: "here", at: { ms: 0 }, to: 1 }, { at: { after: "hare" }, to: 2 }, { at: { line: "L01", word: "eleven" }, to: 3 }, { to: 4 }] },
        { name: "walks", cues: [] },
        { name: "left", reads: ["right"], cues: [] },
        { name: "right", reads: ["left"], cues: [] }
      ]
    }
    const plan = Scene.resolve(scene, { tracks: { walk, left: walk, right: walk } })
    expect(codes(plan)).toEqual([
      ["scene-no-track", "/tracks/1/name"],
      ["scene-cue", "/tracks/0/cues/3"],
      ["scene-cycle", "/tracks/2/reads"],
      ["scene-cycle", "/tracks/3/reads"],
      ["scene-no-cue", "/tracks/0/cues/1/at/after"],
      ["scene-no-word", "/tracks/0/cues/2/at/word"]
    ])
    // An after one letter off names the cue it means; the staff for no track, the track it means.
    expect(plan.problems.find((each) => each.code === "scene-no-cue")?.change).toEqual({ op: "replace", path: "/tracks/0/cues/1/at/after", value: "here" })
    expect(plan.problems.find((each) => each.code === "scene-no-track")?.change).toEqual({ op: "replace", path: "/tracks/1/name", value: "walk" })
    // Two cues of one track that wait on each other through another track's cue.
    const looped = Scene.resolve({ tracks: [{ name: "a", cues: [{ id: "a0", at: { ms: 0 }, to: 1 }, { id: "a1", at: { after: "b0" }, to: 2 }] }, { name: "b", cues: [{ id: "b0", at: { after: "a1" }, to: 1 }] }] }, { tracks: { a: walk, b: walk } })
    expect(codes(looped)).toEqual([["scene-cycle", "/tracks/1/cues/0/at/after"]])
  })

  it("is the same from data or in a pipe", () => {
    const scene: Scene.Scene = { tracks: [{ name: "walk", cues: [{ at: { ms: 0 }, to: 3 }] }] }
    const plan = Scene.resolve(scene, { tracks: { walk } })
    expect(Scene.resolve({ tracks: { walk } })(scene)).toEqual(plan)
    expect(Scene.frame(15)(plan)).toEqual(Scene.frame(plan, 15))
    expect(Scene.reach(plan)(plan)).toEqual([])
  })
})

// ---------------------------------------------------------------------------------------------- the act track

// Seek's toy: a box at x, y on a 400 by 300 room, `open` wider, beside a floor tile and a shelf.
type Toy = Readonly<{ x: number; y: number; open: number }>
const REST: Toy = { x: 10, y: 10, open: 0 }
const box = (id: string, x: number, y: number, width: number, height: number): Mark.Mark => ({ id, role: "node", of: [], shape: { type: "box", x, y, width, height } })
const draw = (s: Toy): Mark.Picture => ({ width: 400, height: 300, marks: [box("ball.body", s.x, s.y, 20 + 10 * s.open, 20), box("floor", 100, 200, 80, 10), box("shelf", 300, 60, 60, 10)] })
const context: Seek.Context<Toy> = { start: REST, draw, room: { width: 400, height: 300 } }
const put = (path: string, value: number): Problem.Edit => ({ op: "replace", path, value })
const isToy = (value: unknown): value is Toy => Predicate.hasProperty(value, "x") && Predicate.hasProperty(value, "y") && Predicate.hasProperty(value, "open")
const isBox = (value: unknown): value is Mark.Box => ["x", "y", "width", "height"].every((key) => Predicate.hasProperty(value, key) && Predicate.isNumber(value[key]))
const figureOf = (shown: unknown): Toy | undefined => (Predicate.hasProperty(shown, "figure") && isToy(shown.figure) ? shown.figure : undefined)

/** Three acts: onto the floor, a closest, and up onto the shelf. */
const ACTS: ReadonlyArray<Seek.Act> = [
  {
    id: "floor",
    mark: 600,
    keys: [
      { at: -400, base: "from", spec: { _tag: "Fixed", patch: [] } },
      { at: 0, spec: { _tag: "Vary", paths: ["/x", "/y"], low: [0, 0], high: [380, 280] }, goals: [{ _tag: "Touch", part: "body", on: "floor", toward: { x: 0, y: 1 } }], ease: "cubic-out" },
      { at: 300, spec: { _tag: "Fixed", patch: [put("/open", 1)] }, settle: { path: "/open", by: 0.3, hz: 3, decay: 6 } }
    ]
  },
  {
    id: "choose",
    mark: 1500,
    hold: 300,
    keys: [{ at: -300, base: "from", spec: { _tag: "Fixed", patch: [] } }, { at: 0, spec: { _tag: "Closest", specs: [{ _tag: "Fixed", patch: [put("/x", 20)] }, { _tag: "Fixed", patch: [put("/x", 300)] }] }, goals: [{ _tag: "Reach", part: "body", at: { x: 320, y: 220 } }] }]
  },
  {
    id: "shelf",
    mark: 2400,
    keys: [{ at: -500, base: "from", spec: { _tag: "Fixed", patch: [] } }, { at: 0, spec: { _tag: "Vary", paths: ["/x", "/y"], low: [0, 0], high: [380, 280] }, goals: [{ _tag: "Touch", part: "body", on: "shelf", toward: { x: 0, y: 1 } }], arc: { path: "/y", by: -40 } }]
  }
]
const cueOf = (act: Seek.Act): unknown => ({ id: act.id, at: { ms: act.mark }, align: "lands", keys: act.keys, ...(act.hold === undefined ? {} : { hold: act.hold }) })

describe("the act track", () => {
  const toy = ActTrack.make(context)
  const plan = Scene.resolve({ tracks: [{ name: "toy", cues: ACTS.map(cueOf) }] }, { tracks: { toy } })

  it("plans each act as REPORT-3's apply and at do: Seek.resolve of the act from where the figure is, afresh, read by Seek.frame", () => {
    const planned: Array<Seek.Planned<Toy>> = []
    const seen: Array<Problem.Problem> = []
    ACTS.forEach((act, index) => {
      const begins = Seek.frame({ start: REST, acts: planned }, act.mark + (act.keys[0]?.at ?? 0))
      const one = Seek.resolve([act], { ...context, start: begins })
      planned.push(...one.acts)
      seen.push(...one.problems.map((problem) => ({ ...problem, path: problem.path.replace(/^\/0/, `/tracks/0/cues/${index}`) })))
    })
    // Seek's problems, each at the cue's path in place of the act's in its list of one.
    expect(plan.problems).toEqual(seen)
    expect(planned).toHaveLength(3)
    const times = Array.from({ length: 61 }, (_, at) => at * 50)
    expect(times.map((ms) => figureOf(Scene.frame(plan, ms).toy))).toEqual(times.map((ms) => Seek.frame({ start: REST, acts: planned }, ms)))
    // Each act lands on its mark, and the next may start once its touch is held.
    expect(spansOf(plan)).toEqual([[0, 200, 600, 800], [1, 1200, 1500, 1800], [2, 1900, 2400, 2600]])
  })

  it("lands an act on its word, and puts Seek's problems at the cue's path", () => {
    const missed: Seek.Act = { id: "reach", mark: 0, keys: [{ at: -200, base: "from", spec: { _tag: "Fixed", patch: [] } }, { at: 0, spec: { _tag: "Fixed", patch: [put("/x", 0)] }, goals: [{ _tag: "Reach", part: "body", at: { x: 390, y: 290 } }] }] }
    const worded = Scene.resolve({ words: WORDS, tracks: [{ name: "toy", cues: [{ at: { line: "L01", word: "three" }, align: "lands", keys: missed.keys }] }] }, { tracks: { toy } })
    const act = worded.played[0]?.steps[0]?.to
    expect(Predicate.hasProperty(act, "act") && Predicate.hasProperty(act.act, "main") ? act.act.main : undefined).toBe(700)
    expect(codes(worded)).toEqual([["seek-unmet", "/tracks/0/cues/0/keys/1/goals/0"]])
  })

  it("solves each act afresh, so an act's solve starts where its own keys say, not where the act before's settled", () => {
    // Twice along the floor, each touching it where its vary starts: the second's vary sits where the first's did.
    const along = (x: number, mark: number): unknown => ({
      at: { ms: mark },
      align: "lands",
      keys: [
        { at: -300, base: "from", spec: { _tag: "Fixed", patch: [] } },
        { at: 0, spec: { _tag: "During", patch: [put("/y", 180)], spec: { _tag: "Vary", paths: ["/x"], start: [x], low: [0], high: [380] } }, goals: [{ _tag: "Touch", part: "body", on: "floor", toward: { x: 0, y: 1 }, within: 1 }] }
      ]
    })
    const twice = Scene.resolve({ tracks: [{ name: "toy", cues: [along(110, 600), along(150, 1500)] }] }, { tracks: { toy } })
    expect(codes(twice)).toEqual([])
    expect([600, 1500].map((ms) => figureOf(Scene.frame(twice, ms).toy)?.x)).toEqual([110, 150])
  })

  it("hands a planned key to a drag at the key's path, so the drag keeps the key's choice", () => {
    type Slider = Readonly<{ value: number }>
    const slide = (s: Slider): Mark.Picture => ({ width: 300, height: 40, marks: [box("thumb", 20 + s.value - 6, 14, 12, 12)] })
    const choice: Seek.Spec = { _tag: "Closest", specs: [{ _tag: "Fixed", patch: [put("/value", 0)] }, { _tag: "Fixed", patch: [put("/value", 200)] }], stickiness: 20 }
    const slider = ActTrack.make<Slider>({ start: { value: 40 }, draw: slide, room: { width: 300, height: 40 } })
    const played = Scene.resolve({ tracks: [{ name: "slider", cues: [{ at: { ms: 0 }, keys: [{ at: 0, spec: choice, goals: [{ _tag: "Reach", part: "thumb", at: { x: 220, y: 20 } }] }] }] }] }, { tracks: { slider } })
    const step = played.played[0]?.steps[0]
    const drag: Drag.Context<Slider> = { draw: slide, part: "thumb", anchor: { x: 0.5, y: 0.5 }, start: { value: 40 } }
    // 95 px from the first choice and 105 from the second: fresh, a drag takes the first; from the planned key, the
    // second, which the key chose, holds it, 20 px sticky.
    expect(Drag.step(Drag.fromData(choice, { value: 40 }).spec, drag, {}, { x: 115, y: 20 }).drop.value).toBe(0)
    expect(step === undefined ? undefined : ActTrack.drag(step as Track.Step<ActTrack.State<Slider>, ActTrack.Cue>, 0, drag, { x: 115, y: 20 })?.drop.value).toBe(200)
  })
})

// ---------------------------------------------------------------------------------------------- the camera and the page

const bodyOf = (_track: string, shown: unknown): Mark.Box | undefined => {
  const figure = figureOf(shown)
  return figure === undefined ? undefined : { x: figure.x, y: figure.y, width: 20 + 10 * figure.open, height: 20 }
}

describe("the camera track", () => {
  const toy = ActTrack.make(context)
  const camera = CameraTrack.make({ start: { x: 0, y: 0, width: 400, height: 300 }, room: { width: 400, height: 300 }, subject: bodyOf })

  it("frames each act of the track it reads, cut as the act starts, round the figure as the act lands", () => {
    const plan = Scene.resolve({
      tracks: [{ name: "toy", cues: ACTS.map(cueOf) }, { name: "camera", reads: ["toy"], cues: [{ at: { ms: 0 }, duration: 3000, shot: { _tag: "Shots", track: "toy", pad: 10 } }] }]
    }, { tracks: { toy, camera } })
    expect(plan.problems.filter((problem) => !problem.code.startsWith("seek-"))).toEqual([])
    const view = (ms: number): Mark.Box | undefined => {
      const shown = Scene.frame(plan, ms).camera
      return Predicate.hasProperty(shown, "view") && isBox(shown.view) ? shown.view : undefined
    }
    const starts = plan.played[0]?.steps.map((step) => step.span) ?? []
    expect(starts).toHaveLength(3)
    for (const span of starts) {
      const body = bodyOf("toy", Scene.frame(plan, span.lands).toy)
      expect(body).toBeDefined()
      const at = view(span.start)
      // The view holds the body, with 10 px round it, at the room's shape.
      expect(at !== undefined && body !== undefined && at.x <= body.x - 10 + 1e-9 && at.x + at.width >= body.x + body.width + 10 - 1e-9).toBe(true)
      expect(at === undefined ? 0 : at.width / at.height).toBeCloseTo(400 / 300, 9)
      expect(view(span.start - 1)).not.toEqual(at)
    }
  })

  it("moves to a set-up on a score's camera path, and names a track it looks at but doesn't read", () => {
    const plan = Scene.resolve({
      tracks: [{ name: "toy", cues: [] }, { name: "camera", cues: [{ at: { ms: 1000 }, align: "lands", duration: 500, shot: { _tag: "Set", view: { x: 100, y: 100, width: 40, height: 30 } } }, { at: { ms: 2000 }, shot: { _tag: "Follow", track: "toy" } }] }]
    }, { tracks: { toy, camera } })
    expect(codes(plan)).toEqual([["camera-no-read", "/tracks/1/cues/1/shot/track"]])
    expect(plan.problems[0]?.change).toEqual({ op: "add", path: "/tracks/1/reads/-", value: "toy" })
    const at = (ms: number) => Scene.frame(plan, ms).camera
    expect(at(400)).toEqual({ view: { x: 0, y: 0, width: 400, height: 300 } })
    expect(at(1000)).toEqual({ view: { x: 100, y: 100, width: 40, height: 30 } })
    expect(at(750)).not.toEqual(at(1000))
  })
})

describe("the page track", () => {
  const layout = {
    viewport: { width: 800, height: 600 },
    places: [{ id: "copy", box: { x: 100, y: 50, width: 40, height: 20 } }, { id: "search", box: { x: 300, y: 50, width: 200, height: 30 } }]
  }

  it("sends each contact on its place's point: the inputs a take is filmed from, and a place the layout doesn't have a problem", () => {
    const scene: Scene.Scene = {
      words: WORDS,
      tracks: [{ name: "page", cues: [{ at: { line: "L01", word: "two" }, kind: "press", on: { place: "copy" }, by: "hand:right" }, { at: { ms: 900 }, kind: "type", on: { place: "serch" }, text: "zip" }, { at: { ms: 1200 }, kind: "hover", on: { x: 5, y: 6 } }] }]
    }
    const plan = Scene.resolve(scene, { tracks: { page: PageTrack.track }, layout })
    expect(PageTrack.inputs(plan, "page")).toEqual([
      { ms: 400, kind: "press", on: { place: "copy" }, point: { x: 120, y: 60 }, by: "hand:right" },
      { ms: 1200, kind: "hover", on: { x: 5, y: 6 }, point: { x: 5, y: 6 } }
    ])
    expect(codes(plan)).toEqual([["page-no-place", "/tracks/0/cues/1/on/place"]])
    expect(plan.problems[0]?.change).toEqual({ op: "replace", path: "/tracks/0/cues/1/on/place", value: "search" })
  })
})

// ---------------------------------------------------------------------------------------------- the model track

const FLOW: Flowchart.Model = { title: "Paying for postage", nodes: [{ id: "maya", label: "Maya" }, { id: "usps", label: "Postal Service" }], edges: [{ from: "maya", to: "usps" }], steps: [{ nodes: ["maya"], note: "Maya pays." }, { nodes: ["usps"], note: "The Postal Service takes it." }] }
const SAID: Cue.Words = {
  L05: [["To", 16570, 16680], ["mail", 16680, 16970], ["the", 16970, 17210], ["box,", 17210, 17570], ["Maya", 17850, 17890], ["has", 17890, 18120], ["to", 18120, 18270], ["pay", 18270, 18490], ["the", 18550, 18730], ["Postal", 18730, 19190], ["Service.", 19190, 19810]],
  L06: [["That", 20669, 20889], ["payment", 20939, 21449], ["is", 21459, 21609], ["called", 21609, 22039], ["postage.", 22059, 22589]]
}
// The score test's cues, each channel's in time: a track folds its cues as written, where a score sorts them.
const MODEL_CUES: ReadonlyArray<Cue.Cue> = [
  { _tag: "Edit", id: "box", at: { line: "L05", word: "box" }, duration: 150, patch: [{ op: "add", path: "/nodes/-", value: { id: "box", label: "Box" } }] },
  { _tag: "Step", at: { line: "L05", word: "to", nth: 2 }, step: 0 },
  { _tag: "Camera", at: { after: "box", delay: 100 }, on: { node: "box" } },
  { _tag: "Vary", at: { line: "L05", word: "pay" }, align: "lands", duration: 900, patch: [{ op: "replace", path: "/nodes/0/label", value: "Maya pays" }] },
  { _tag: "Step", at: { max: [{ ms: 20000 }, { line: "L06" }], delay: -69 }, step: 1 },
  { _tag: "Pin", at: { line: "L06", word: "post" }, part: "node:box" }
]

describe("the model track", () => {
  it("is today's score: a scene with one model track frames as Score.resolve and Score.frame do", () => {
    const timeline = Score.resolve(Flowchart, Score.make("flowchart", FLOW, MODEL_CUES, { words: SAID }))
    const model = ModelTrack.make(Flowchart, { type: "flowchart", model: FLOW })
    const plan = Scene.resolve({ words: SAID, tracks: [{ name: "model", cues: MODEL_CUES }] }, { tracks: { model } })
    expect(timeline.problems).toEqual([])
    expect(plan.problems).toEqual([])
    expect(plan.played[0]?.steps.map((step) => [step.span.start, step.span.end]).sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0))).toEqual(timeline.changes.map((change) => [change.start, change.end]))
    const frameOf = (ms: number) => {
      const shown = Scene.frame(plan, ms).model
      return Predicate.hasProperty(shown, "frame") ? shown.frame : undefined
    }
    for (let ms = 17210; ms <= timeline.duration; ms += 40) expect(frameOf(ms), `at ${ms} ms`).toEqual(Score.frame(timeline, ms))
  })

  it("puts the score's problems with a cue at the cue's path in the scene", () => {
    const model = ModelTrack.make(Flowchart, { type: "flowchart", model: FLOW })
    const plan = Scene.resolve({ tracks: [{ name: "model", cues: [{ _tag: "Pin", at: { ms: 0 }, part: "node:nope" }] }] }, { tracks: { model } })
    expect(codes(plan)).toEqual([["cue-no-part", "/tracks/0/cues/0/part"]])
  })
})

// ---------------------------------------------------------------------------------------------- random scenes

const Seed = Schema.Struct({ seed: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2 ** 30 })), staves: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 3 })) })
const randomOf = (seed: number) => {
  let s = seed
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const PAGE = { viewport: { width: 800, height: 600 }, places: [{ id: "a", box: { x: 10, y: 10, width: 20, height: 20 } }, { id: "b", box: { x: 100, y: 10, width: 20, height: 20 } }] }

/** A random scene: walks and a page, each cue on a time, a word, another cue's end, which may wait on it, or the latest of two. */
const sceneOf = (seed: number, staves: number): Scene.Scene => {
  const next = randomOf(seed)
  const int = (below: number) => Math.floor(next() * below)
  const ids = Array.from({ length: staves * 5 }, (_, at) => `c${at}`)
  const anchorOf = (): Cue.Anchor => {
    const kind = int(4)
    if (kind === 0) return { ms: int(2000) }
    if (kind === 1) return { line: "L01", word: ["one", "three", "five", "eight"][int(4)] ?? "one", delay: int(3) === 0 ? -int(200) : 0 }
    if (kind === 2) return { after: ids[int(ids.length)] ?? "c0", delay: int(150) }
    return { max: [{ ms: int(1500) }, { after: ids[int(ids.length)] ?? "c0" }] }
  }
  const tracks = Array.from({ length: staves }, (_, staff): Scene.Staff => ({
    name: `walk${staff}`,
    cues: Array.from({ length: 1 + int(5) }, (_, at) => ({ ...(next() < 0.7 ? { id: `c${staff * 5 + at}` } : {}), at: anchorOf(), ...(next() < 0.3 ? { align: "lands" } : {}), to: int(30), ...(next() < 0.5 ? { hold: int(200) } : {}) }))
  }))
  const page: Scene.Staff = { name: "page", cues: Array.from({ length: int(4) }, () => ({ at: anchorOf(), kind: "press", on: { place: next() < 0.9 ? (next() < 0.5 ? "a" : "b") : "c" } })) }
  return { words: WORDS, tracks: [...tracks, page] }
}
const tracksOf = (scene: Scene.Scene): Scene.Tracks => Object.fromEntries(scene.tracks.map((staff) => [staff.name, staff.name === "page" ? PageTrack.track : walk]))
const resolved = (scene: Scene.Scene) => Scene.resolve(scene, { tracks: tracksOf(scene), layout: PAGE })

/** The scene with one cue changed in what it shows: where it walks to, or when it comes. */
const mutated = (scene: Scene.Scene, seed: number): Scene.Scene => {
  const next = randomOf(seed ^ 0x5bd1e995)
  const staves = scene.tracks.filter((staff) => staff.name !== "page" && staff.cues.length > 0)
  const staff = staves[Math.floor(next() * staves.length)]
  if (staff === undefined) return scene
  const index = Math.floor(next() * staff.cues.length)
  const cues = staff.cues.map((cue, at) => {
    if (at !== index || !Predicate.hasProperty(cue, "to") || !Predicate.hasProperty(cue, "at")) return cue
    return next() < 0.5 ? { ...cue, to: (Number(cue.to) + 1 + Math.floor(next() * 10)) % 30 } : { ...cue, at: { max: [cue.at, { ms: Math.floor(next() * 2000) }] } }
  })
  return { ...scene, tracks: scene.tracks.map((each) => (each === staff ? { ...staff, cues } : each)) }
}

const inReach = (reach: ReadonlyArray<Scene.Reach>, track: string, ms: number): boolean => reach.some((each) => each.track === track && ms >= each.start && ms < each.end)

describe("random scenes", () => {
  it.prop("give the same plan however often they're resolved, and the same frame in any order", { random: Seed }, ({ random }) => {
    const scene = sceneOf(random.seed, random.staves)
    const a = resolved(scene)
    expect(resolved(scene)).toEqual(a)
    const end = a.duration + 300
    const times = Array.from({ length: 40 }, (_, i) => Math.round((i * end) / 39) - 20)
    const forward = times.map((ms) => Scene.frame(a, ms))
    const order = times.map((ms, i) => [ms, (i * 7919) % 40] as const).sort((x, y) => x[1] - y[1])
    const shuffled = new Map(order.map(([ms]) => [ms, Scene.frame(a, ms)]))
    const backward = new Map([...times].reverse().map((ms) => [ms, Scene.frame(a, ms)]))
    times.forEach((ms, i) => {
      expect(shuffled.get(ms)).toEqual(forward[i])
      expect(backward.get(ms)).toEqual(forward[i])
    })
  })

  it.prop("reach where a frame-by-frame diff finds two plans differ, and nowhere else", { random: Seed }, ({ random }) => {
    const scene = sceneOf(random.seed, random.staves)
    const a = resolved(scene)
    const b = resolved(mutated(scene, random.seed))
    const reach = Scene.reach(a, b)
    const end = Math.max(a.duration, b.duration) + 300
    const differs = (track: string, ms: number) => JSON.stringify(Scene.frame(a, ms)[track]) !== JSON.stringify(Scene.frame(b, ms)[track])
    const names = a.played.map((each) => each.name)
    // Every time a frame differs is in reach: on a grid, and either side of each edge of a cue.
    const edges = [...a.played, ...b.played].flatMap((each) => each.steps.flatMap((step) => [step.span.start, step.span.lands, step.span.end])).flatMap((edge) => [edge - 0.6, edge - 0.4, edge + 0.1])
    for (const track of names) for (const ms of [...Array.from({ length: Math.ceil(end / 5) + 20 }, (_, i) => i * 5 - 50), ...edges]) if (differs(track, ms)) expect(inReach(reach, track, ms), `${track} at ${ms} ms`).toBe(true)
    // And each span in reach has a time where they differ.
    for (const span of reach) {
      const from = Number.isFinite(span.start) ? span.start : -100
      const to = Number.isFinite(span.end) ? span.end : from + 1000
      const tries = [0.01, 0.25, 0.5, 0.75, 0.99].map((share) => from + (to - from) * share)
      expect(tries.some((ms) => differs(span.track, ms)), JSON.stringify(span)).toBe(true)
    }
  })

  it.prop("make every overlap on a track a problem, play no two cues of a track at once, and put every problem at a path the scene has", { random: Seed }, ({ random }) => {
    const scene = sceneOf(random.seed, random.staves)
    const plan = resolved(scene)
    plan.played.forEach((played, staff) => {
      const kept = new Set(played.steps.map((step) => step.index))
      let end = -Infinity
      played.spans.forEach((span, index) => {
        if (span === undefined) return
        const path = `/tracks/${staff}/cues/${index}/at`
        const overlaps = span.start < end - Scene.TIE
        expect(plan.problems.some((problem) => problem.code === "scene-overlap" && problem.path === path), path).toBe(overlaps)
        if (overlaps) expect(kept.has(index)).toBe(false)
        if (kept.has(index)) end = span.end
      })
    })
    for (const problem of plan.problems) {
      const [, tracks, staff, cues, cue] = problem.path.split("/")
      expect(tracks).toBe("tracks")
      expect(scene.tracks[Number(staff)], problem.path).toBeDefined()
      if (cues === "cues") expect(scene.tracks[Number(staff)]?.cues[Number(cue)], problem.path).toBeDefined()
    }
  })
})
