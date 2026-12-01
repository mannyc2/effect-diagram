/**
 * How Seek's motion moves, not where it lands, read off the kit's own swallow and hop as a page draws them: each
 * part's speed carries through a key unless something hits there, the flaps and eyes trail the body and swing on when
 * it stops, a settle starts from the speed its number had, and a figure that has stopped is never still.
 */
import { describe, expect, it } from "@effect/vitest"
import { Predicate } from "effect"
import { Mark, Motion } from "effect-diagram"
import { Seek } from "effect-diagram/score/seek"
import { Cast, Moves, Perform, Poses, Specs } from "../examples/character/index.ts"

type State = Specs.State
type Point = Readonly<{ x: number; y: number }>

const OPTIONS = { style: "kraft", size: { width: 1280, height: 800 } }

const middleOf = (picture: Mark.Picture, part: string): Point | undefined => {
  const mark = picture.marks.find((each) => each.id.endsWith(`.${part}`))
  if (mark === undefined) return undefined
  const box = Mark.bounds(mark)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

const planned = (act: Seek.Act, start: State) => {
  const draw = Specs.drawOf(OPTIONS)
  const plan = Seek.resolve([act], Specs.contextOf(start, OPTIONS))
  const [only] = plan.acts
  if (only === undefined) throw new Error(`${act.id} planned nothing: ${plan.problems.map((each) => each.what).join("; ")}`)
  return { plan, act: only, at: (ms: number) => Seek.frame(plan, ms, Specs.mix), draw }
}

const actor = { model: Poses.apply(Cast.make("parcel"), "at-ease"), scale: 0.8, seed: 3 }
const chip = { x: 330, y: 300, width: 60, height: 40 }
const swallowStart = Specs.startOf(actor, { x: 80, y: 340 }, 1, { item: chip })
const swallow = planned(Specs.swallow({ id: "swallow", mark: 1250, dir: 1, base: swallowStart.model }), swallowStart)
const card = { x: 780, y: 140, width: 440, height: 96 }
const hopStart = Specs.startOf({ ...actor, scale: 0.6 }, { x: 70, y: 780 }, 1)
const hop = planned(Specs.hopOnto({ id: "onto", mark: 650, on: card }), hopStart)
// The slam the film's style:ink act asks: from where he stands up onto a style card, at two-thirds size.
const ink = { x: 1096, y: 298, width: 135, height: 179 }
const slamFrom = { x: 1163, y: 489 }
const slamStart = Specs.startOf({ ...actor, scale: 0.667 }, slamFrom, 1, { card: ink })
const slam = planned(Specs.slam({ id: "slam", mark: 1100, dir: 1, base: slamStart.model, scale: 0.667, from: slamFrom, target: "card", box: ink }), slamStart)
// The film's hop up to the panel's top, planned from him tilted with a flap up waving, as the film's acts are.
const leapFrom = { x: 388, y: 573 }
const leapTo = { x: 1016, y: 215 }
const leapStand = Specs.startOf({ ...actor, scale: 1.5 }, leapFrom, 1)
const leapStart = { ...leapStand, model: Perform.handless(["tilt", "wave"].reduce(Poses.apply, actor.model)) }
const leap = planned(Specs.hopOnto({ id: "leap", mark: 1500, from: leapFrom, to: leapTo, base: leapStand.model, scale: 1.5, scales: [1.5, 0.667], height: 140 }), leapStart)
// The film's shove of the body.w knob 60 px on, at a third of his size, from just past the spot he pushes from,
// planned from him tilted with a flap up waving; and from afar, and from the spot itself.
const knob = { x: 1052.3, y: 170, width: 16, height: 16 }
const shoveFrom = { x: 1026.3, y: 186 }
const shoved = (from: Point) => {
  const stand = Specs.startOf({ ...actor, scale: 1 / 3 }, from, 1, { knob })
  const start = { ...stand, model: Perform.handless(["tilt", "wave"].reduce(Poses.apply, actor.model)) }
  return planned(Specs.shove({ id: "shove", mark: 1300, base: stand.model, scale: 1 / 3, from, target: "knob", box: knob, by: 60 }), start)
}
const shove = shoved(shoveFrom)

// The unpack as the film's unpack node:hub act asks it, eager: a crate put down before him, lower than his mouth reaches,
// planned from him with it inside, hidden where his mouth will meet its spot, as a swallow leaves it.
const unpackFrom = { x: 200, y: 600 }
const crate = { x: 560, y: 520, width: 120, height: 50 }
const unpackTo = { x: 520, y: 560 }
const unpackStand = Specs.startOf(actor, unpackFrom, 1, { crate })
const mouthAt = Moves.mouthFor({ model: unpackStand.model, scale: 0.8 }, unpackTo, unpackFrom.y, 1)
const unpackStart = { ...unpackStand, targets: { crate: { box: crate, dx: mouthAt.x - 620, dy: mouthAt.y - 545, sx: 0, sy: 0, turn: 40 } } }
const unpack = planned(Specs.unpack({ id: "unpack", mark: 1300, dir: 1, base: unpackStand.model, scale: 0.8, mood: "eager", from: unpackFrom, item: "crate", box: crate, to: unpackTo }), unpackStart)

// The film's drop onto its mark at one and a half size, from three of his heights over it, onto a corner: a fall of
// 420 ms, the touch 470 ms in, held two frames, and the box down flat on its bottom 200 ms after it.
const arriveAt = { x: 388, y: 573 }
const arriveStand = Specs.startOf({ ...actor, scale: 1.5 }, arriveAt, 1)
const drop = 3 * Moves.heightOf({ model: arriveStand.model, scale: 1.5 })
const arrival = planned(Specs.arrive({ id: "arrive", mark: 1000, base: arriveStand.model, scale: 1.5, at: arriveAt }), { ...arriveStand, place: { ...arriveStand.place, y: arriveAt.y - drop }, floor: null })
// The film's cheer and shrug where he stands mid-frame, calm: the cheer's crouch 240 ms, its air 360 and its waves 160
// apart; the shrug over the other way 450 ms in.
const reactAt = { x: 640, y: 573 }
const reactStand = Specs.startOf({ ...actor, scale: 1.5 }, reactAt, 1)
const cheering = planned(Specs.cheer({ id: "cheer", mark: 1000, base: reactStand.model, scale: 1.5, at: reactAt }), reactStand)
const shrugging = planned(Specs.shrug({ id: "shrug", mark: 1000, base: reactStand.model, at: reactAt }), reactStand)
// A grapple across the page: the tape stuck to a dock's middle, the dock reeled 240 px in, three heaves of it.
const dock = { x: 760, y: 380, width: 120, height: 60 }
const grappleFrom = { x: 200, y: 700 }
const grappleStart = Specs.startOf(actor, grappleFrom, 1, { dock })
const grapple = planned(Specs.grapple({ id: "grapple", mark: 1500, dir: 1, base: grappleStart.model, scale: 0.8, from: grappleFrom, target: "dock", box: dock, by: { x: -240, y: 0 } }), grappleStart)
// The film's bite of the pointer, scooted up to and dragged down and back, at one and a half size: the pointer a
// little lower than the film's, where this box's jaw reaches its bottom.
const pointer = { x: 559, y: 195, width: 24, height: 24 }
const biteFrom = { x: 388, y: 573 }
const biteStart = Specs.startOf({ ...actor, scale: 1.5 }, biteFrom, 1, { pointer })
const bite = planned(Specs.bite({ id: "bite", mark: 2500, dir: 1, base: biteStart.model, scale: 1.5, from: biteFrom, target: "pointer", box: pointer, by: { x: -40, y: 30 } }), biteStart)

// Onsite's verbs as its page plays them, at three-tenths size and calm, each planned from him tilted with a flap up
// waving and eased out of it over the page's blend of 120 ms: a read of an answer's two lines, a wait on the dock with
// its end near him and one with nothing near, the leave off past the page's edge, a press on a search field and a
// press on a stamp beside him, and the travel down to the dock.
const onsite = { ...actor, scale: 0.3 }
const waving = Perform.handless(["tilt", "wave"].reduce(Poses.apply, actor.model))
const answer = { x: 105, y: 432.484375, width: 464, height: 36 }
const readFrom = { x: 87, y: 468.484375 }
const readStand = Specs.startOf(onsite, readFrom, 1, { answer })
const reading = planned(Specs.read({ id: "read", mark: 1500, base: readStand.model, scale: 0.3, from: readFrom, target: "answer", box: answer, lines: 2, join: 120 }), { ...readStand, model: waving })
const waitAt = { x: 872, y: 788 }
const waitStand = Specs.startOf(onsite, waitAt, 1)
const waitFor = (edge?: Readonly<{ x0: number; x1: number; y: number }>) =>
  planned(Specs.wait({ id: "wait", mark: 500, base: waitStand.model, scale: 0.3, seed: 3, at: waitAt, length: 8000, edge, join: 120 }), { ...waitStand, model: waving })
const waiting = waitFor()
const leaveFrom = { x: 850, y: 458.75 }
const leaveTo = { x: 1360, y: 458.75 }
const leaveStand = Specs.startOf(onsite, leaveFrom, 1)
const leaving = planned(Specs.leave({ id: "leave", mark: 1000, base: leaveStand.model, scale: 0.3, from: leaveFrom, to: leaveTo, join: 120 }), { ...leaveStand, model: waving })
const field = { x: 454.8125, y: 390.71875, width: 116, height: 25 }
const pressFrom = { x: 412.5625, y: 390.71481977610523 }
const pressed = (from: Point, box: Readonly<{ x: number; y: number; width: number; height: number }>) => {
  const stand = Specs.startOf(onsite, from, 1, { field: box })
  return planned(Specs.slam({ id: "press", mark: 1500, dir: 1, base: stand.model, scale: 0.3, from, target: "field", box }), { ...stand, model: waving })
}
const pressing = pressed(pressFrom, field)
const travelFrom = { x: 872, y: 458.75 }
const travelTo = { x: 872, y: 788 }
const travelStand = Specs.startOf(onsite, travelFrom, 1)
const travelling = planned(Specs.hopOnto({ id: "travel", mark: 1500, from: travelFrom, to: travelTo, base: travelStand.model, scale: 0.3, scales: [0.3, 0.3] }), { ...travelStand, model: waving })

/**
 * Every number in a state, by pointer, but the clock, which the engine sets and no key moves, and the floor, which
 * steps to none as he leaves it and back as he lands on another.
 */
const numbersIn = (state: unknown, at = ""): ReadonlyArray<string> =>
  typeof state === "number"
    ? (at === "/clock" || at === "/floor" ? [] : [at])
    : Predicate.isObject(state)
    ? Object.entries(state).flatMap(([key, value]) => numbersIn(value, `${at}/${key}`))
    : []

/** A number's top speed over an act, a second, sampled at 240 frames a second. */
const topOf = (figure: typeof swallow, path: string): number => {
  let [top, last] = [0, numberOf(figure.at(figure.act.start), path)]
  for (let ms = figure.act.start; ms <= figure.act.end; ms += 1000 / 240) {
    const now = numberOf(figure.at(ms), path)
    top = Math.max(top, Math.abs(now - last) * 240)
    last = now
  }
  return top
}

describe("Seek's motion", () => {
  for (const [name, figure] of [["the swallow", swallow], ["the hop", hop], ["the slam", slam], ["the kit's hop", leap], ["the shove", shove], ["the unpack", unpack], ["the arrive", arrival], ["the cheer", cheering], ["the shrug", shrugging], ["the grapple", grapple], ["the bite", bite]] as const) {
    it(`${name}: every number the act moves keeps its speed through every key where nothing hits`, () => {
      const jumps: Array<string> = []
      for (const path of numbersIn(figure.act.keys[0]?.state)) {
        const top = topOf(figure, path)
        if (top < 1e-6) continue
        for (const key of figure.act.keys) {
          if (key.contact === true) continue
          // Each side's speed over a quarter of a millisecond, so a short way's own bend isn't read as a jump.
          const [a, b, c] = [key.ms - 0.25, key.ms, key.ms + 0.25].map((ms) => numberOf(figure.at(ms), path))
          const jump = Math.abs(((c ?? 0) - (b ?? 0)) * 4000 - ((b ?? 0) - (a ?? 0)) * 4000)
          if (jump > top / 10) jumps.push(`${path} at ${Math.round(key.ms - figure.act.mark)} ms: ${jump.toPrecision(3)} of ${top.toPrecision(3)} a second`)
        }
      }
      expect(jumps).toEqual([])
    })
  }

  it("the hop: its flaps trail the body, lifting as it falls and swinging on after it lands", () => {
    const series = (path: string) => Array.from({ length: 300 }, (_, i) => hop.act.start + i * 5).map((ms) => ({ ms, value: numberOf(hop.at(ms), path) }))
    const fall = series("/place/y")
    const flap = series("/model/flaps/left/open")
    // The body's fastest fall, and the flap's widest opening, which comes after it.
    const fastest = fall.slice(1).reduce((best, each, i) => (each.value - (fall[i]?.value ?? 0) > best.speed ? { ms: each.ms, speed: each.value - (fall[i]?.value ?? 0) } : best), { ms: 0, speed: -Infinity })
    const widest = flap.reduce((best, each) => (each.value > best.value ? each : best), { ms: 0, value: -Infinity })
    expect(widest.value).toBeGreaterThan(0.2)
    expect(widest.ms - fastest.ms).toBeGreaterThanOrEqual(40)
    // After the landing the flap still moves, where the keys hold it shut.
    const after = flap.filter((each) => each.ms > hop.act.main + 60 && each.ms < hop.act.main + 400).map((each) => each.value)
    expect(Math.max(...after) - Math.min(...after)).toBeGreaterThan(0.05)
  })

  it("the swallow: from the touch through the gulp he is never dead still, his body and his pupils moving in every 50 ms", () => {
    const still: Array<string> = []
    for (let ms = swallow.act.main; ms + 50 <= swallow.act.main + 150; ms += 1000 / 60)
      for (const part of ["body.front", "eye.left.pupil"]) {
        // How far the part goes in the window, frame by frame, so a swing's turn isn't read as a stop.
        const points = [0, 1, 2, 3].map((frame) => middleOf(swallow.draw(swallow.at(ms + (frame * 50) / 3)), part))
        const way = points.slice(1).reduce((sum, p, i) => {
          const q = points[i]
          return p === undefined || q === undefined ? sum : sum + Math.hypot(p.x - q.x, p.y - q.y)
        }, 0)
        if (way < 0.1) still.push(`${part} at ${Math.round(ms - swallow.act.main)} ms`)
      }
    expect(still).toEqual([])
  })

  it("the hop: its settle starts from the speed the rack had, with no kick at its key", () => {
    const key = hop.act.keys.find((each) => each.settle !== undefined)
    expect(key).toBeDefined()
    if (key === undefined) return
    const rack = (ms: number) => numberOf(hop.at(ms), "/model/body/rack")
    const [before, after] = [(rack(key.ms) - rack(key.ms - 2)) * 500, (rack(key.ms + 2) - rack(key.ms)) * 500]
    expect(Math.abs(after - before)).toBeLessThan(0.05)
  })

  it("the hop: once he has stopped he is never still, his body moving in every quarter second for two seconds", () => {
    const end = hop.act.end
    const still: Array<number> = []
    for (let ms = end; ms < end + 2000; ms += 125) {
      const [a, b] = [middleOf(hop.draw(hop.at(ms)), "body.front"), middleOf(hop.draw(hop.at(ms + 250)), "body.front")]
      if (a !== undefined && b !== undefined && Math.hypot(b.x - a.x, b.y - a.y) < 0.02) still.push(Math.round(ms - end))
    }
    expect(still).toEqual([])
  })

  it("the swallow: from the gulp until he stands, no number the keys move changes speed by more than a quarter of its top from one frame to the next, but at a contact", () => {
    const { act } = swallow
    const gulp = act.keys.find((key) => key.contact === true && key.ms > act.main)
    expect(gulp).toBeDefined()
    if (gulp === undefined) return
    const contacts = act.keys.filter((key) => key.contact === true).map((key) => key.ms)
    // A number a follow moves is a spring, its speed its own; a number that moves under a hundredth isn't seen.
    const followed = new Set((act.follow ?? []).map((follow) => follow.path))
    const frames = Array.from({ length: Math.floor(((act.end - gulp.ms) * 60) / 1000) + 1 }, (_, i) => gulp.ms + (i * 1000) / 60)
    const states = frames.map(swallow.at)
    const steps: Array<string> = []
    for (const path of numbersIn(act.keys[0]?.state)) {
      if (followed.has(path)) continue
      const values = states.map((state) => numberOf(state, path))
      if (Math.max(...values) - Math.min(...values) < 0.01) continue
      const speeds = values.slice(1).map((value, i) => (value - (values[i] ?? 0)) * 60)
      const top = Math.max(...speeds.map(Math.abs))
      for (let i = 1; i < speeds.length; i++) {
        if (contacts.some((ms) => ms > (frames[i - 1] ?? 0) && ms <= (frames[i + 1] ?? 0))) continue
        const step = Math.abs((speeds[i] ?? 0) - (speeds[i - 1] ?? 0))
        if (step > top / 4) steps.push(`${path} at ${Math.round((frames[i] ?? 0) - act.main)} ms: ${(step / top).toFixed(2)} of its top`)
      }
    }
    expect(steps).toEqual([])
  })

  it("the swallow: after the gulp his face reads, no change of it more than half done in a frame of film, and the scrunch holding his eyes shut a quarter second", () => {
    const { act } = swallow
    const gulp = act.keys.find((key) => key.contact === true && key.ms > act.main)
    expect(gulp).toBeDefined()
    if (gulp === undefined) return
    const film = 1000 / 24
    const ms = Array.from({ length: Math.floor(act.end - gulp.ms) + 1 }, (_, i) => gulp.ms + i)
    const states = ms.map(swallow.at)
    const pops: Array<string> = []
    for (const path of numbersIn(act.keys[0]?.state).filter((each) => /^\/model\/(eyes\/(left|right)\/open|brows\/|mouth\/)/.test(each))) {
      const values = states.map((state) => numberOf(state, path))
      // Each change is a run one way, from where the number turns to where it turns back.
      const turns = [0]
      for (let i = 1, way = 0; i < values.length; i++) {
        const now = Math.sign(Math.round(((values[i] ?? 0) - (values[i - 1] ?? 0)) * 1e6))
        if (now !== 0 && way !== 0 && now !== way) turns.push(i - 1)
        if (now !== 0) way = now
      }
      turns.push(values.length - 1)
      for (let t = 1; t < turns.length; t++) {
        const [from, to] = [turns[t - 1] ?? 0, turns[t] ?? 0]
        const whole = Math.abs((values[to] ?? 0) - (values[from] ?? 0))
        if (whole < 0.05) continue
        let most = to - from < film ? whole : 0
        for (let i = from; i + film <= to; i++) most = Math.max(most, Math.abs((values[Math.round(i + film)] ?? 0) - (values[i] ?? 0)))
        if (most > whole / 2) pops.push(`${path} from ${Math.round((ms[from] ?? 0) - act.main)} ms: ${(most / whole).toFixed(2)} of it in a frame`)
      }
    }
    expect(pops).toEqual([])
    const shut = states.filter((state) => numberOf(state, "/model/eyes/left/open") <= 0.1 && numberOf(state, "/model/eyes/right/open") <= 0.1).length
    expect(shut).toBeGreaterThanOrEqual(250)
  })

  it("the swallow: he settles onto upright breathing already, his squash never under a fifth of the breath's top speed in the 150 ms after the last key", () => {
    // A breath begun on the last key eases in from rest, so he crept at under 1 px/s for a tenth of a second first.
    const last = swallow.act.keys.at(-1)?.ms ?? swallow.act.end
    const top = Specs.BREATH.by * 2 * Math.PI * Specs.BREATH.hz
    const slow: Array<string> = []
    for (let ms = last; ms <= last + 150; ms += 5) {
      const speed = Math.abs(numberOf(swallow.at(ms + 0.5), "/model/body/squash") - numberOf(swallow.at(ms - 0.5), "/model/body/squash")) * 1000
      if (speed < top / 5) slow.push(`${Math.round(ms - last)} ms: ${(speed / top).toFixed(2)} of the breath's top`)
    }
    expect(slow).toEqual([])
  })

  it("the swallow: planned from the pose he is in, facing front, he stands as the verb does and lands the touch either way the item lies", () => {
    // The film's swallow at the hub: a wide card, its middle about where he stands, its top a pixel over his feet,
    // so he faces it one way or the other by a few pixels. Its touch once kept his turn and smile from the pose he
    // started in, and missed facing left.
    const from = { x: 640, y: 400 }
    const misses = [-8, -4, 4, 8].flatMap((dx) => {
      const dir = dx >= 0 ? 1 : -1
      const hub = { x: from.x + dx - 78, y: from.y - 1, width: 155, height: 54 }
      const stand = Specs.startOf({ ...actor, scale: 0.48 }, from, dir, { item: hub })
      const plan = Seek.resolve([Specs.swallow({ id: "swallow", mark: 1250, dir, base: stand.model })], Specs.contextOf({ ...stand, model: actor.model }, OPTIONS))
      return plan.problems.map((each) => `${dx} px: ${each.what}`)
    })
    expect(misses).toEqual([])
  })

  it("carries speed through the context's own mix: a zoom by its logarithm stays one, and keeps its speed through a key", () => {
    type Zoom = Readonly<{ w: number }>
    const log = (a: Zoom, b: Zoom, p: number): Zoom => ({ w: Math.exp(Math.log(a.w) + (Math.log(b.w) - Math.log(a.w)) * p) })
    const context: Seek.Context<Zoom> = { start: { w: 100 }, draw: () => ({ width: 1, height: 1, marks: [] }), room: { width: 1, height: 1 }, mix: log }
    const to = (w: number): Seek.Spec => ({ _tag: "Fixed", patch: [{ op: "replace", path: "/w", value: w }] })
    const zoom = (ws: ReadonlyArray<number>) => Seek.resolve([{ id: "zoom", mark: 0, keys: ws.map((w, i) => ({ at: i * 1000, ...(i === 0 ? { base: "from" as const } : {}), spec: to(w) })) }], context)
    // From rest to rest, halfway in time is halfway in the logarithm: 400 between 100 and 1600, where a line gives 850.
    const once = zoom([100, 1600, 1600])
    expect(Seek.frame(once, 500, log).w).toBeCloseTo(400, 6)
    // Through a key it passes, the speed in is the speed out.
    const twice = zoom([100, 400, 1600, 1600])
    const w = (ms: number) => Seek.frame(twice, ms, log).w
    const [into, out] = [(w(1000) - w(999.75)) * 4000, (w(1000.25) - w(1000)) * 4000]
    expect(into).toBeGreaterThan(100)
    expect(Math.abs(out - into)).toBeLessThan(into / 100)
  })

  it("keeps a key's own ease where nothing carries into it: from rest to rest, the way is the ease the key asks for", () => {
    type Line = Readonly<{ x: number }>
    const context: Seek.Context<Line> = { start: { x: 0 }, draw: () => ({ width: 1, height: 1, marks: [] }), room: { width: 1, height: 1 } }
    const ease = { kind: "bezier" as const, x1: 0.65, y1: 0, x2: 0.35, y2: 1 }
    const plan = Seek.resolve([{ id: "drag", mark: 1000, keys: [{ at: -1000, base: "from", spec: { _tag: "Fixed", patch: [] } }, { at: 0, spec: { _tag: "Fixed", patch: [{ op: "replace", path: "/x", value: 100 }] }, ease }] }], context)
    for (const p of [0.1, 0.25, 0.5, 0.75, 0.9]) expect(Seek.frame(plan, p * 1000).x).toBeCloseTo(100 * Motion.ease(ease, p), 3)
  })

  it("keeps every key where it was solved: the frame at a key's time is its state", () => {
    for (const figure of [swallow, hop])
      for (const key of figure.act.keys) {
        const frame = figure.at(key.ms)
        expect(numberOf(frame, "/place/x")).toBeCloseTo(numberOf(key.state, "/place/x"), 6)
        expect(numberOf(frame, "/model/body/tip")).toBeCloseTo(numberOf(key.state, "/model/body/tip"), 6)
      }
  })
})

/**
 * The frames a part stops dead on, in ms from the act's start, read off its drawing at 60 a second from `from` to `to`
 * ms as the film's measure reads it (motion-dragology's looks/tracks.ts): from a third of its top speed or more to
 * under a fiftieth within two frames.
 */
const deadStops = (figure: typeof swallow, part: string, from: number, to: number): ReadonlyArray<number> => {
  const frames = Array.from({ length: Math.floor(((to - from) * 60) / 1000) + 1 }, (_, i) => from + (i * 1000) / 60)
  const points = frames.map((ms) => middleOf(figure.draw(figure.at(ms)), part))
  const speeds = points.slice(0, -1).map((p, i) => {
    const q = points[i + 1]
    return p === undefined || q === undefined ? 0 : Math.hypot(q.x - p.x, q.y - p.y) * 60
  })
  const top = Math.max(0, ...speeds)
  return speeds.flatMap((speed, i) =>
    i > 0 && (speeds[i - 1] ?? 0) >= top / 3 && (speed < top / 50 || (speeds[i + 1] ?? Infinity) < top / 50) ? [Math.round((frames[i] ?? 0) - figure.act.start)] : []
  )
}

const numberOf = (state: unknown, path: string): number =>
  Number(path.split("/").slice(1).reduce<unknown>((value, key) => (Predicate.isObject(value) ? Reflect.get(value, key) : undefined), state))

describe("the slam", () => {
  const { act } = slam
  const touch: Seek.Goal = { _tag: "Touch", part: "body", on: "card", toward: { x: 0, y: 1 }, within: 1 }
  const off = (ms: number) => Math.abs(Seek.read([touch], slam.draw(slam.at(ms)), OPTIONS.size)[0]?.error ?? Infinity)
  const launch = act.keys.find((key) => key.contact === true)

  it("lands on the contact frame, his drawn bottom on the card's drawn top squashed under him, and rides it up as it springs back", () => {
    expect(numberOf(slam.at(act.main - 1000 / 60), "/targets/card/sy")).toBe(1)
    expect(numberOf(slam.at(act.main), "/targets/card/sy")).toBeCloseTo(0.72, 6)
    expect(off(act.main)).toBeLessThan(1)
    // From the hold's end to the act's, the card springs back past its height and settles, and he stays on it.
    const ride = Array.from({ length: Math.floor((act.end - act.main - 100) / 10) }, (_, i) => act.main + 100 + i * 10)
    expect(Math.max(...ride.map((ms) => numberOf(slam.at(ms), "/targets/card/sy")))).toBeGreaterThan(1.02)
    expect(ride.filter((ms) => off(ms) > 1).map((ms) => Math.round(ms - act.main))).toEqual([])
  })

  it("holds the hit a tenth of a second, every number the keys move still, its shake kicking him up off the card and back", () => {
    const hit = slam.at(act.main)
    // The eyes' spring, its speed its own, swings on through it, so he is never dead still where the kit's picture is.
    const followed = new Set((act.follow ?? []).map((follow) => follow.path))
    for (const ms of [act.main + 20, act.main + 50, act.main + 99])
      for (const path of numbersIn(hit).filter((path) => !followed.has(path))) expect(Math.abs(numberOf(slam.at(ms), path) - numberOf(hit, path))).toBeLessThan(1e-9)
    const placeAt = (ms: number) => Specs.frameOf(slam.at(ms)).place.y
    expect(placeAt(act.main + 36) - placeAt(act.main)).toBeLessThan(-1)
    expect(placeAt(act.main + 80)).toBeCloseTo(placeAt(act.main), 6)
    expect(Math.hypot(Specs.frameOf(slam.at(act.main + 25)).shake.x, Specs.frameOf(slam.at(act.main + 25)).shake.y)).toBeGreaterThan(0.5)
  })

  it("trails his flaps two frames behind his body, as the kit's do: folded as he springs up, flung open on the hit and slapped shut", () => {
    expect(launch).toBeDefined()
    if (launch === undefined) return
    const flapAt = (ms: number) => numberOf(slam.at(ms), "/model/flaps/left/open")
    // The body stretches up at once off the crouch; the flaps open after it.
    expect(numberOf(slam.at(launch.ms + 33), "/model/body/squash")).toBeCloseTo(1.22, 2)
    expect(flapAt(launch.ms + 33)).toBeLessThan(0.1)
    expect(flapAt(launch.ms + 100)).toBeGreaterThan(1)
    // Open on the hit and shut 40 ms later, each two frames behind and after the hold.
    expect(flapAt(act.main + 100 + 107)).toBeCloseTo(1.4, 2)
    expect(flapAt(act.main + 100 + 147)).toBeCloseTo(0, 2)
  })

  it("leaves the kit's sparks at their times: peanuts as he leaves and lands, a burst, a word, a postmark left on the card", () => {
    const kinds = (ms: number) => Specs.frameOf(slam.at(ms)).accents.map((each) => each.kind)
    expect(launch).toBeDefined()
    if (launch === undefined) return
    expect(kinds(launch.ms + 10)).toEqual(["dust"])
    expect(kinds(act.main + 10)).toEqual(["burst", "postmark", "dust", "word"])
    expect(Specs.frameOf(slam.at(act.main + 10)).trail).toBe(0)
    expect(Specs.frameOf(slam.at(act.main - 100)).trail).toBe(1)
    expect(kinds(act.end + 2000)).toEqual(["postmark"])
  })

  it("rises out of the squat with its speed building over frames, not at its top on the first, and holds the act as long as the kit's", () => {
    // VERB-ISSUES #2: a snap off the squat left at full speed, a jump in the film on the flat member.
    const squat = act.main + 100 + 160
    const squash = (ms: number) => numberOf(slam.at(ms), "/model/body/squash")
    const speeds = Array.from({ length: 6 }, (_, i) => Math.abs(squash(squat + ((i + 1) * 1000) / 60) - squash(squat + (i * 1000) / 60)))
    expect(speeds[0] ?? 0).toBeLessThan(Math.max(...speeds) / 2)
    // The next act may start where the kit's slam ended, when the postmark's life is over.
    expect(act.hold).toBe(100 + 750)
  })
})

describe("the kit's hop", () => {
  const { act } = leap
  const launch = act.keys.find((key) => key.contact === true)
  const flapAt = (ms: number) => numberOf(leap.at(ms), "/model/flaps/left/open")

  it("starts from the model it is planned from, and stands him as the kit does as he crouches", () => {
    expect(launch).toBeDefined()
    if (launch === undefined) return
    expect(numberOf(leap.at(act.start), "/model/body/lean")).toBeCloseTo(0.13, 6)
    expect(numberOf(leap.at(act.start), "/model/flaps/right/open")).toBeCloseTo(1.95, 6)
    expect(numberOf(leap.at(launch.ms), "/model/body/lean")).toBeCloseTo(0, 6)
    expect(numberOf(leap.at(launch.ms), "/model/flaps/right/open")).toBeCloseTo(0, 6)
  })

  it("lands on the contact frame on its point, at the size it ends at, flatter than its crouch", () => {
    const landed = leap.at(act.main)
    expect([numberOf(landed, "/place/x"), numberOf(landed, "/place/y"), numberOf(landed, "/place/scale"), numberOf(landed, "/floor")]).toEqual([leapTo.x, leapTo.y, 0.667, leapTo.y])
    expect(numberOf(landed, "/model/body/squash")).toBeCloseTo(0.72, 6)
    expect(leap.at(act.main - 1000 / 60).floor).toBe(null)
  })

  it("eases his size by its logarithm as his feet cross, at every key in the air", () => {
    const [dx, dy] = [leapTo.x - leapFrom.x, leapTo.y - leapFrom.y]
    const air = act.keys.filter((key) => key.ms > (launch?.ms ?? 0) && key.ms < act.main)
    expect(air.length).toBeGreaterThan(4)
    for (const key of air) {
      const along = Math.min(1, Math.max(0, ((numberOf(key.state, "/place/x") - leapFrom.x) * dx + (numberOf(key.state, "/place/y") - leapFrom.y) * dy) / (dx * dx + dy * dy)))
      expect(numberOf(key.state, "/place/scale")).toBeCloseTo(1.5 * (0.667 / 1.5) ** along, 6)
    }
  })

  it("is never dead still in the landing's squash, and trails his flaps two frames behind his body", () => {
    expect(numberOf(leap.at(act.main + 90), "/model/body/squash") - numberOf(leap.at(act.main + 10), "/model/body/squash")).toBeGreaterThan(0.002)
    expect(launch).toBeDefined()
    if (launch === undefined) return
    expect(flapAt(launch.ms + 33)).toBeLessThan(0.1)
    expect(flapAt(launch.ms + 100)).toBeGreaterThan(1)
    expect(flapAt(act.main + 67)).toBeCloseTo(0.2, 2)
    // Shut by the key where he is down a little, the kit's shut two frames behind its own at 200 ms.
    expect(flapAt(act.main + 300)).toBeCloseTo(0, 6)
  })

  it("leaves the kit's peanuts as he leaves and lands, and his trail in the air", () => {
    const kinds = (ms: number) => Specs.frameOf(leap.at(ms)).accents.map((each) => each.kind)
    expect(launch).toBeDefined()
    if (launch === undefined) return
    expect(kinds(launch.ms + 10)).toEqual(["dust"])
    expect(kinds(act.main + 10)).toEqual(["dust"])
    expect(Specs.frameOf(leap.at(act.main - 100)).trail).toBe(1)
    expect(Specs.frameOf(leap.at(act.main + 10)).trail).toBe(0)
  })
})

describe("the shove", () => {
  const { act } = shove
  const touch: Seek.Goal = { _tag: "Touch", part: "body", on: "knob", toward: { x: 1, y: 0 }, within: 1 }
  const off = (figure: typeof shove, ms: number) => Math.abs(Seek.read([touch], figure.draw(figure.at(ms)), OPTIONS.size)[0]?.error ?? Infinity)
  const xAt = (figure: typeof shove, ms: number) => numberOf(figure.at(ms), "/place/x")
  // The kit's beats at his calm tempo, in ms from the touch: set 360 ms before it, held 67 after it, the first heave
  // 160 ms on, each 460, the last let go of; and the spot he pushes from, where he is as he sets himself.
  const [set, hold, first, beat] = [360, 67, 227, 460]
  const touched = act.keys.filter((key) => key.readings.length > 0)
  const letGo = touched[touched.length - 1]?.ms ?? act.main
  const spot = xAt(shove, act.main - set)

  it("starts from the model it is planned from, scoots back to the kit's spot, and leans in faster as he comes", () => {
    expect(numberOf(shove.at(act.start), "/model/flaps/right/open")).toBeCloseTo(1.95, 6)
    // His flap up folds as he goes, shut by the time he sets himself: 200 ms before the touch, at his calm tempo.
    expect(numberOf(shove.at(act.start + 100), "/model/flaps/right/open")).toBeGreaterThan(1)
    expect(numberOf(shove.at(act.main - 200), "/model/flaps/right/open")).toBeCloseTo(0, 6)
    // Back 10 px in two cycles, his top a step behind his base each time.
    expect(shoveFrom.x - spot).toBeGreaterThan(5)
    const scoot = Array.from({ length: 80 }, (_, i) => act.start + 100 + i * 10).filter((ms) => ms < act.main - set)
    expect(Math.max(...scoot.map((ms) => numberOf(shove.at(ms), "/model/body/rack")))).toBeGreaterThan(0.1)
    // The pin takes him over by the square of the time, so each 50 ms on the way in he goes further than in the last.
    const ins = [201, 151, 101, 51, 1].map((ms) => xAt(shove, act.main - ms))
    const steps = ins.slice(1).map((x, i) => x - (ins[i] ?? 0))
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1] ?? 0)
  })

  it("touches on the contact frame, his drawn face on the knob's near side, and keeps it there through every heave until he lets go", () => {
    expect(off(shove, act.main - 1000 / 60)).toBeGreaterThan(1)
    expect(off(shove, act.main)).toBeLessThan(1)
    expect(letGo - act.main).toBeCloseTo(first + 4 * beat, 6)
    const ride = Array.from({ length: Math.floor((letGo - act.main - hold) / 10) + 1 }, (_, i) => act.main + hold + i * 10)
    expect(ride.filter((ms) => off(shove, ms) > 1).map((ms) => Math.round(ms - act.main))).toEqual([])
  })

  it("holds the touch two frames, every number still but his breath and his eyes' spring, the picture shaken", () => {
    const hit = shove.at(act.main)
    const moving = new Set([...(act.follow ?? []).map((follow) => follow.path), "/model/body/squash"])
    for (const ms of [act.main + 20, act.main + 50, act.main + hold])
      for (const path of numbersIn(hit).filter((path) => !moving.has(path))) expect(Math.abs(numberOf(shove.at(ms), path) - numberOf(hit, path))).toBeLessThan(1e-9)
    expect(Math.hypot(Specs.frameOf(shove.at(act.main + 20)).shake.x, Specs.frameOf(shove.at(act.main + 20)).shake.y)).toBeGreaterThan(0)
    expect(Specs.frameOf(shove.at(act.main + hold + 1)).shake).toEqual({ x: 0, y: 0 })
  })

  it("squeezes the knob on the touch and shoves it 60 px on in four heaves of 15, each a smooth share, held between them", () => {
    expect(numberOf(shove.at(act.main - 1000 / 60), "/targets/knob/sx")).toBe(1)
    expect(numberOf(shove.at(act.main), "/targets/knob/sx")).toBeCloseTo(0.95, 6)
    for (let i = 0; i < 4; i++) {
      const start = act.main + first + i * beat
      const dxAt = (ms: number) => numberOf(shove.at(ms), "/targets/knob/dx")
      expect(dxAt(start)).toBeCloseTo(15 * i, 0)
      // Halfway through the heave in time, halfway in the way: the kit's smooth share.
      expect(dxAt(start + 0.225 * beat)).toBeCloseTo(15 * i + 7.5, 0)
      expect(dxAt(start + 0.45 * beat)).toBeCloseTo(15 * (i + 1), 0)
      // Held, the last knocked by under a pixel as it stops.
      expect(Math.abs(dxAt(start + 0.6 * beat) - 15 * (i + 1))).toBeLessThan(1)
    }
    expect(numberOf(shove.at(act.end), "/targets/knob/dx")).toBeCloseTo(60, 0)
  })

  it("steps back to his spot once he lets go, his eyes off the knob's far side, and his flaps shut throughout", () => {
    expect(numberOf(shove.at(act.main), "/model/eyes/gazeX")).toBeGreaterThan(0.8)
    expect(xAt(shove, letGo) - spot).toBeGreaterThan(50)
    expect(xAt(shove, letGo + 250)).toBeCloseTo(spot, 6)
    expect(Math.abs(numberOf(shove.at(act.end), "/model/eyes/gazeX"))).toBeLessThan(0.05)
    const flapsAt = (ms: number) => Math.max(numberOf(shove.at(ms), "/model/flaps/left/open"), numberOf(shove.at(ms), "/model/flaps/right/open"))
    expect(Math.max(...act.keys.filter((key) => key.ms >= act.main - 200).map((key) => flapsAt(key.ms)))).toBeCloseTo(0, 6)
  })

  it("leaves the kit's sparks: a burst on the touch, peanuts kicked back on each heave, and sweat over the heaves", () => {
    const kinds = (ms: number) => Specs.frameOf(shove.at(ms)).accents.map((each) => each.kind)
    const emote = (ms: number) => Specs.frameOf(shove.at(ms)).emote?.kind
    expect(kinds(act.main - 10)).toEqual([])
    expect(kinds(act.main + 10)).toEqual(["burst"])
    expect(kinds(act.main + first + 10)).toEqual(["burst", "dust"])
    for (let i = 1; i < 4; i++) expect(kinds(act.main + first + i * beat + 10)).toEqual(["dust"])
    expect(emote(act.main + first + 100)).toBeUndefined()
    expect(emote(act.main + first + 0.3 * beat + 10)).toBe("sweat")
    expect(emote(letGo + 200)).toBeUndefined()
  })

  // VERB-ISSUES #3: planned from a flap up, the way's first key took it shut in a tenth of a second, the kit's join, and
  // its last frames still moved at over a third of its top speed: a dead stop at +83 and +100 ms on the film's shoves.
  it("folds out of the model he is planned from with no dead stop on the way to the touch, read off the drawing as the film reads it", () => {
    for (const figure of [shove, shoved({ x: spot, y: 186 })])
      for (const part of ["body.front", "flap.left", "flap.right", "eye.left.pupil", "mouth"]) expect([part, deadStops(figure, part, figure.act.start, figure.act.main)]).toEqual([part, []])
  })

  it("shoves a target whose id holds the name of the part that touches it as he shoves one that doesn't", () => {
    const stand = Specs.startOf({ ...actor, scale: 1 / 3 }, shoveFrom, 1, { "design:body.w": knob })
    const start = { ...stand, model: Perform.handless(["tilt", "wave"].reduce(Poses.apply, actor.model)) }
    const named = planned(Specs.shove({ id: "shove", mark: 1300, base: stand.model, scale: 1 / 3, from: shoveFrom, target: "design:body.w", box: knob, by: 60 }), start)
    expect(named.plan.problems).toEqual([])
    for (const ms of [act.main, act.main + 500, letGo]) expect(xAt(named, ms)).toBeCloseTo(xAt(shove, ms), 6)
  })

  // VERB-ISSUES #4: eager, his rock to rest at 0.3 of a beat came 16 ms before his step back, a quarter second, and the
  // plan refused the act.
  it("plans in every mood with its keys in time order, rocking to rest no sooner than he is back on his spot", () => {
    const stand = Specs.startOf({ ...actor, scale: 1 / 3 }, shoveFrom, 1, { knob })
    for (const mood of Object.keys(Perform.TEMPO) as ReadonlyArray<Perform.Mood>) {
      const act = Specs.shove({ id: "shove", mark: 1300, base: stand.model, scale: 1 / 3, mood, from: shoveFrom, target: "knob", box: knob, by: 60 })
      expect([mood, Seek.resolve([act], Specs.contextOf(stand, OPTIONS)).problems.map((problem) => problem.code)]).toEqual([mood, []])
    }
  })

  it("from afar hops to the same spot first, and from the spot itself stands still until he sets himself", () => {
    const hopped = shoved({ x: 900, y: 186 })
    const aloft = hopped.act.keys.find((key) => key.state.floor === null)
    expect(aloft).toBeDefined()
    expect(numberOf(aloft?.state, "/place/y")).toBeLessThan(186 - 5)
    expect(xAt(hopped, hopped.act.main - set)).toBeCloseTo(spot, 6)
    expect(off(hopped, hopped.act.main)).toBeLessThan(1)
    expect(Specs.frameOf(hopped.at(hopped.act.main - set - 110)).accents.map((each) => each.kind)).toEqual(["dust"])
    const there = shoved({ x: spot, y: 186 })
    const before = Array.from({ length: 20 }, (_, i) => there.act.start + i * 5).map((ms) => xAt(there, ms))
    expect(Math.max(...before) - Math.min(...before)).toBeLessThan(1e-9)
    expect(off(there, there.act.main)).toBeLessThan(1)
  })
})

describe("the unpack", () => {
  const { act } = unpack
  const stood = { model: unpackStand.model, scale: 0.8 }
  const spot = Moves.mouthSpot(stood, mouthAt, unpackFrom.y, 1)
  const contacts = act.keys.filter((key) => key.contact === true)
  const round = (value: number) => Math.round(value * 1000) / 1000
  // The crate's middle, size and turn, to a thousandth.
  const item = (ms: number) => {
    const posed = unpack.at(ms).targets["crate"]
    return posed === undefined ? undefined : { x: round(620 + posed.dx), y: round(545 + posed.dy), size: round(posed.sx), turn: round(posed.turn) }
  }
  const mouth = { x: round(mouthAt.x), y: round(mouthAt.y) }

  it("hops back to where his mouth meets the spot, landing there on a contact frame, and on the touch stands where the kit's pin stands him, tipped as far, his flaps' leading tip on the line through it", () => {
    const landing = contacts[1]
    expect(landing).toBeDefined()
    if (landing === undefined) return
    expect(unpack.at(landing.ms - 1000 / 60).floor).toBe(null)
    expect(numberOf(unpack.at(landing.ms), "/place/x")).toBeCloseTo(spot.x, 6)
    expect(numberOf(unpack.at(landing.ms), "/floor")).toBe(unpackFrom.y)
    const touch = act.keys.find((key) => key.ms === act.main)
    expect(touch?.readings.map((reading) => reading.met)).toEqual([true])
    expect(Math.abs(numberOf(unpack.at(act.main), "/place/x") - spot.x)).toBeLessThan(1)
    expect(numberOf(unpack.at(act.main), "/model/body/tip")).toBeCloseTo(Moves.mouthed(stood, 1, mouthAt, unpackFrom.y).body.tip, 6)
  })

  it("brings the crate out of his mouth, turned and growing from a fifth of a second before the touch to its size on it, then down to its spot, fastest as it lands, with a knock in its size", () => {
    expect(item(act.start)?.size).toBe(0)
    expect(item(act.main - 200)).toEqual({ ...mouth, size: 0, turn: 40 })
    expect(item(act.main)).toEqual({ ...mouth, size: 1, turn: 0 })
    expect(item(act.main + 160)).toEqual({ ...unpackTo, size: 1, turn: 0 })
    const fall = (ms: number) => (item(act.main + ms + 1000 / 60)?.y ?? 0) - (item(act.main + ms)?.y ?? 0)
    expect(fall(160 - 1000 / 60)).toBeGreaterThan(5 * fall(0))
    expect(fall(160)).toBeCloseTo(0, 6)
    const sizes = Array.from({ length: 70 }, (_, i) => item(act.main + 160 + i * 5)?.size ?? 1)
    expect(Math.max(...sizes)).toBeGreaterThan(1.05)
    expect(Math.min(...sizes)).toBeLessThan(0.98)
  })

  it("holds the touch from a tenth of a second before it to 120 ms after, every number the keys move still but his breath", () => {
    const hit = unpack.at(act.main)
    const followed = new Set((act.follow ?? []).map((follow) => follow.path))
    const held = numbersIn(hit).filter((path) => !followed.has(path) && !path.startsWith("/targets/") && path !== "/model/body/squash")
    for (const ms of [act.main - 99, act.main - 50, act.main + 50, act.main + 119])
      for (const path of held) expect(Math.abs(numberOf(unpack.at(ms), path) - numberOf(hit, path))).toBeLessThan(1e-9)
    expect(Math.abs(numberOf(unpack.at(act.main + 119), "/model/body/squash") - numberOf(unpack.at(act.main - 99), "/model/body/squash"))).toBeGreaterThan(0.002)
  })

  it("keeps his flaps with his body, as the kit's unpack does with no lag: leaning back with them a little open, wide as he tips in, 1.75 on the touch, 1.3 up, 1.7 laughing and shut standing", () => {
    const lean = contacts[2]
    expect(lean).toBeDefined()
    if (lean === undefined) return
    expect(numberOf(unpack.at(lean.ms), "/model/body/tip")).toBeCloseTo(0.06, 6)
    const flapsAt = (ms: number) => numberOf(unpack.at(ms), "/model/flaps/left/open")
    expect([flapsAt(lean.ms), flapsAt(act.main - 200), flapsAt(act.main), flapsAt(act.main + 240), flapsAt(act.main + 432), flapsAt(act.main + 667)].map(round)).toEqual([0.9, 1.9, 1.75, 1.3, 1.7, 0])
  })

  it("leaves the kit's sparks at their times: peanuts as he lands and as the crate comes out, a word, and a sparkle", () => {
    const kinds = (ms: number) => Specs.frameOf(unpack.at(ms)).accents.map((each) => each.kind)
    const landing = contacts[1]
    expect(landing).toBeDefined()
    if (landing === undefined) return
    expect(kinds(landing.ms + 10)).toEqual(["dust"])
    expect(kinds(act.main - 60)).toEqual([])
    expect(kinds(act.main - 40)).toEqual(["dust"])
    expect(kinds(act.main + 60)).toEqual(["dust", "word"])
    expect(Specs.frameOf(unpack.at(act.main + 90)).emote).toBeUndefined()
    expect(Specs.frameOf(unpack.at(act.main + 110)).emote?.kind).toBe("sparkle")
  })
})

const kindsAt = (figure: typeof swallow, ms: number) => Specs.frameOf(figure.at(ms)).accents.map((each) => each.kind)

/** His squash as the key at a time has it, without the breath every frame adds to it. */
const squashAt = (figure: typeof swallow, ms: number) => numberOf(figure.act.keys.find((key) => Math.abs(key.ms - ms) < 1e-6)?.state, "/model/body/squash")

/**
 * Where a figure's rock to rest from `from` ms isn't the kit's own: at each key from it on, its tip as Perform.rock has
 * it, `first` radians toward `toward`; and the widest it swings.
 */
const rockOf = (figure: typeof swallow, base: typeof actor.model, from: number, first: number, toward: number) => {
  const keys = figure.act.keys.filter((key) => key.ms >= from)
  const off = keys.flatMap((key) => {
    const kit = Perform.rock((key.ms - from) / 1000, Perform.put(base, { "body.squash": numberOf(key.state, "/model/body/squash") }), first, toward)
    return Math.abs(numberOf(key.state, "/model/body/tip") - kit) > 1e-9 ? [`${Math.round(key.ms - figure.act.main)} ms`] : []
  })
  return { off, widest: Math.max(...keys.map((key) => Math.abs(numberOf(key.state, "/model/body/tip")))) }
}

describe("the arrive", () => {
  const { act } = arrival
  const top = arriveAt.y - drop
  // His own time, the kit's, from the start of the drop: the touch at 470 ms, held 67, after which the scene runs 67 ms behind it.
  const own = (ms: number) => act.main + ms - 470 + (ms > 470 ? 67 : 0)
  const flapAt = (ms: number) => numberOf(arrival.at(own(ms)), "/model/flaps/left/open")

  it("falls from the top of the drop, faster as it goes, onto a corner on the contact frame", () => {
    expect([numberOf(arrival.at(act.start), "/place/y"), arrival.at(act.start).floor]).toEqual([top, null])
    // Halfway through the fall, a quarter of the way down.
    expect(numberOf(arrival.at(own(260)), "/place/y")).toBeCloseTo(top + drop / 4, 6)
    expect(arrival.at(act.main - 1000 / 60).floor).toBe(null)
    const touch = arrival.at(act.main)
    expect([numberOf(touch, "/place/x"), numberOf(touch, "/place/y"), numberOf(touch, "/floor")]).toEqual([arriveAt.x, arriveAt.y, arriveAt.y])
    expect(numberOf(touch, "/model/body/tip")).toBeCloseTo(-0.55, 6)
    expect(squashAt(arrival, act.main)).toBeCloseTo(0.88, 6)
  })

  it("holds the touch two frames, every number the keys move still but his breath and his eyes' spring, and shakes the picture", () => {
    const hit = arrival.at(act.main)
    const moving = new Set([...(act.follow ?? []).map((follow) => follow.path), "/model/body/squash"])
    for (const ms of [act.main + 20, act.main + 50, act.main + 66])
      for (const path of numbersIn(hit).filter((path) => !moving.has(path))) expect(Math.abs(numberOf(arrival.at(ms), path) - numberOf(hit, path))).toBeLessThan(1e-9)
    expect(Math.hypot(Specs.frameOf(arrival.at(act.main + 25)).shake.x, Specs.frameOf(arrival.at(act.main + 25)).shake.y)).toBeGreaterThan(0.5)
    expect(Specs.frameOf(arrival.at(act.main + 80)).shake).toEqual({ x: 0, y: 0 })
  })

  it("tips off the corner onto its bottom, faster as it goes, squashed flat, and skids on the way he faces as he stands", () => {
    // Halfway off the corner, a quarter of the way over.
    expect(numberOf(arrival.at(own(570)), "/model/body/tip")).toBeCloseTo(-0.55 * 0.75, 6)
    expect(numberOf(arrival.at(own(670)), "/model/body/tip")).toBeCloseTo(0, 6)
    expect(squashAt(arrival, own(670))).toBeCloseTo(0.8, 6)
    const U = Perform.unitOf({ model: arriveStand.model, scale: 1.5 })
    expect(numberOf(arrival.at(own(820)), "/place/x")).toBeCloseTo(arriveAt.x + 0.18 * U, 6)
  })

  it("trails his flaps two frames behind his body, through the fall and off the corner", () => {
    expect(flapAt(117)).toBeCloseTo(1.2, 6)
    expect(flapAt(536)).toBeCloseTo(1.6, 6)
    expect(flapAt(537)).toBeCloseTo(1.2, 6)
    expect(flapAt(737)).toBeCloseTo(0.6, 6)
  })

  it("rocks to rest by the kit's own rock, 0.07 radians at most, as he stands up glad", () => {
    const rock = rockOf(arrival, arriveStand.model, own(970), 0.07, 1)
    expect(rock.off).toEqual([])
    expect(rock.widest).toBeCloseTo(0.07, 4)
  })

  it("leaves the kit's sparks: speed lines as he falls, and peanuts and a plop on the touch that live on through its hold", () => {
    expect(kindsAt(arrival, act.main - 100)).toEqual(["speed"])
    expect(kindsAt(arrival, act.main + 10)).toEqual(["dust", "word"])
    expect(kindsAt(arrival, act.main + 67 + 440)).toEqual(["dust", "word"])
    expect(kindsAt(arrival, act.main + 67 + 460)).toEqual(["word"])
    expect(kindsAt(arrival, act.main + 67 + 560)).toEqual([])
  })
})

describe("the cheer", () => {
  const { act } = cheering
  // His own time, the kit's: the crouch until 240 ms, the air until the touch at 600, and six waves from 700, 160 apart.
  const own = (ms: number) => act.main + ms - 600
  const flapsAt = (ms: number) => [numberOf(cheering.at(own(ms)), "/model/flaps/left/open"), numberOf(cheering.at(own(ms)), "/model/flaps/right/open")]

  it("crouches, hops straight up off the floor and lands on the touch flatter than the crouch", () => {
    expect(squashAt(cheering, own(240))).toBeCloseTo(0.84, 6)
    const U = Perform.unitOf({ model: reactStand.model, scale: 1.5 })
    expect(numberOf(cheering.at(own(420)), "/place/y")).toBeCloseTo(reactAt.y - 0.55 * U, 6)
    expect(cheering.at(own(420)).floor).toBe(null)
    const touch = cheering.at(act.main)
    expect([numberOf(touch, "/place/x"), numberOf(touch, "/place/y"), numberOf(touch, "/floor")]).toEqual([reactAt.x, reactAt.y, reactAt.y])
    expect(squashAt(cheering, act.main)).toBeCloseTo(0.82, 6)
  })

  it("flings his flaps wide 34 ms behind his body as he leaves, and waves them six times in turn, one up as the other comes down", () => {
    expect(squashAt(cheering, own(290))).toBeCloseTo(1.14, 6)
    expect(flapsAt(274)[0]).toBeCloseTo(0, 6)
    expect(flapsAt(324)[0]).toBeCloseTo(2.4, 6)
    for (let i = 0; i < 6; i++) {
      const [left, right] = flapsAt(700 + i * 160 + 96 + 34)
      expect([left?.toFixed(6), right?.toFixed(6)]).toEqual(i % 2 === 0 ? ["2.300000", "1.300000"] : ["1.300000", "2.300000"])
    }
  })

  it("rocks to rest by the kit's own rock after the waves, 0.04 radians at most", () => {
    const rock = rockOf(cheering, reactStand.model, own(1660), 0.04, 1)
    expect(rock.off).toEqual([])
    expect(rock.widest).toBeCloseTo(0.04, 4)
  })

  it("inks a check mark beside him as he leaves, leaves peanuts on the touch and a sparkle over him", () => {
    expect(kindsAt(cheering, own(330))).toEqual(["ink"])
    expect(kindsAt(cheering, act.main + 10)).toEqual(["ink", "dust"])
    expect(Specs.frameOf(cheering.at(act.main + 100)).emote?.kind).toBe("sparkle")
    expect(Specs.frameOf(cheering.at(act.main + 960)).emote).toBeUndefined()
  })
})

describe("the shrug", () => {
  const { act } = shrugging
  // His own time, the kit's: tipped back by 400 ms, over the other way from 450, his mark, and the drop at 800.
  const own = (ms: number) => act.main + ms - 450
  const numberAt = (ms: number, path: string) => numberOf(shrugging.at(own(ms)), path)

  it("tips back with his flaps raised unevenly, then over the other way at his mark, a question over him", () => {
    const flaps = (ms: number) => [numberAt(ms, "/model/flaps/left/open").toFixed(6), numberAt(ms, "/model/flaps/right/open").toFixed(6)]
    expect(numberAt(400, "/model/body/tip")).toBeCloseTo(-0.06, 6)
    expect(flaps(467)).toEqual(["1.100000", "0.900000"])
    expect(numberAt(650, "/model/body/tip")).toBeCloseTo(0.06, 6)
    expect(flaps(717)).toEqual(["1.200000", "1.300000"])
    expect(Specs.frameOf(shrugging.at(act.main)).emote?.kind).toBe("question")
  })

  it("drops his flaps two frames behind his body, faster as they go, and stops them where they land", () => {
    expect(squashAt(shrugging, own(920))).toBeCloseTo(0.95, 6)
    expect(numberAt(987, "/model/flaps/left/open")).toBeCloseTo(0, 6)
    const speed = (ms: number) => Math.abs(numberAt(ms + 5, "/model/flaps/left/open") - numberAt(ms, "/model/flaps/left/open")) / 5
    expect(speed(980)).toBeGreaterThan(3 * speed(870))
    expect(act.keys.find((key) => Math.abs(key.ms - own(987)) < 1e-6)?.contact).toBe(true)
  })

  it("rocks to rest by the kit's own rock from where his flaps land, 0.04 radians at most", () => {
    const rock = rockOf(shrugging, reactStand.model, own(920), 0.04, 1)
    expect(rock.off).toEqual([])
    expect(rock.widest).toBeCloseTo(0.04, 4)
  })

  it("never leaves the floor, and touches nothing", () => {
    for (let ms = act.start; ms <= act.end; ms += 10) expect([numberOf(shrugging.at(ms), "/place/y"), numberOf(shrugging.at(ms), "/floor")]).toEqual([reactAt.y, reactAt.y])
    expect(act.keys.every((key) => key.readings.length === 0)).toBe(true)
  })
})

/** Every number but the followed ones the same as at the touch, at each time through a hold. */
const heldThrough = (figure: typeof swallow, times: ReadonlyArray<number>): void => {
  const hit = figure.at(figure.act.main)
  const followed = new Set((figure.act.follow ?? []).map((follow) => follow.path))
  for (const ms of times)
    for (const path of numbersIn(hit).filter((path) => !followed.has(path))) expect(Math.abs(numberOf(figure.at(ms), path) - numberOf(hit, path))).toBeLessThan(1e-9)
}

const shakeAt = (figure: typeof swallow, ms: number): number => Math.hypot(Specs.frameOf(figure.at(ms)).shake.x, Specs.frameOf(figure.at(ms)).shake.y)

describe("the grapple", () => {
  const { act } = grapple
  const tape: Seek.Goal = { _tag: "Touch", part: "tape.strip", on: "dock", within: 1 }
  const off = (ms: number) => Math.abs(Seek.read([tape], grapple.draw(grapple.at(ms)), OPTIONS.size)[0]?.error ?? Infinity)
  const contacts = act.keys.filter((key) => key.contact === true)
  // The crouch the tape fires from, each heave's start, and the release, the last.
  const [fire, release] = [contacts[0], contacts[contacts.length - 1]]
  const heaves = contacts.filter((key) => key.ms > act.main && key !== release)
  const numberAt = (ms: number, path: string) => numberOf(grapple.at(ms), path)
  const kinds = (ms: number) => Specs.frameOf(grapple.at(ms)).accents.map((each) => each.kind)

  it("sticks the tape's drawn end on the dock on the contact frame, the dock thwacked small, and keeps it there as each heave reels the dock a third in", () => {
    expect(grapple.plan.problems).toEqual([])
    expect(off(act.main)).toBeLessThan(1)
    expect(numberAt(act.main - 1000 / 60, "/targets/dock/sx")).toBe(1)
    expect(numberAt(act.main, "/targets/dock/sx")).toBeCloseTo(0.97, 6)
    expect(release).toBeDefined()
    if (release === undefined) return
    const pull = Array.from({ length: Math.floor(((release.ms - act.main) * 60) / 1000) + 1 }, (_, i) => act.main + (i * 1000) / 60)
    expect(pull.filter((ms) => off(ms) > 1).map((ms) => Math.round(ms - act.main))).toEqual([])
    expect(heaves.map((key) => numberAt(key.ms, "/targets/dock/dx"))).toEqual([0, -80, -160].map((dx) => expect.closeTo(dx, 6)))
    expect(numberAt(release.ms, "/targets/dock/dx")).toBeCloseTo(-240, 6)
  })

  it("holds the hit a fifteenth of a second, every number still, its shake shaking him", () => {
    heldThrough(grapple, [act.main + 20, act.main + 50, act.main + 66])
    expect(shakeAt(grapple, act.main + 25)).toBeGreaterThan(0.3)
    expect(shakeAt(grapple, act.main + 70)).toBe(0)
  })

  it("runs the tape out as it flies, fastest at first; heaves back over his heel at each beat, the tape taut; and reels it in as he lets go", () => {
    expect(fire).toBeDefined()
    if (fire === undefined || release === undefined) return
    expect(numberAt(fire.ms, "/model/tape/reach")).toBeCloseTo(0, 6)
    // Halfway through its flight, the tape is three-quarters out, where a line would have it half.
    expect(numberAt((fire.ms + act.main) / 2, "/model/tape/reach")).toBeGreaterThan(0.65)
    expect(numberAt(act.main, "/model/tape/reach")).toBeCloseTo(1, 6)
    // Each heave over his heel, as the key after its start has it.
    for (const heave of heaves) expect(numberOf(act.keys[act.keys.indexOf(heave) + 1]?.state, "/model/body/tip")).toBeCloseTo(0.22, 6)
    expect(numberAt(release.ms, "/model/tape/slack")).toBeCloseTo(0.15, 6)
    expect(numberAt(release.ms + 120, "/model/tape/slack")).toBeCloseTo(0.6, 6)
    expect(numberAt(release.ms + 150, "/model/tape/reach")).toBeCloseTo(0, 6)
    // Upright as the tape comes back, his eyes off the point.
    expect(numberAt(release.ms + 120, "/model/body/tip")).toBeCloseTo(0, 6)
    expect(numberAt(release.ms + 120, "/model/eyes/gazeX")).toBeCloseTo(0, 6)
  })

  it("trails his flaps two frames behind his body as he lets go: a little open after he is upright, and shut after he settles", () => {
    if (release === undefined) return
    const flapAt = (ms: number) => numberAt(ms, "/model/flaps/left/open")
    expect(flapAt(release.ms)).toBeCloseTo(0, 6)
    expect(flapAt(release.ms + 120)).toBeLessThan(0.3)
    expect(flapAt(release.ms + 120 + 67)).toBeCloseTo(0.6, 6)
    expect(flapAt(act.end)).toBeCloseTo(0, 6)
  })

  it("leaves the kit's sparks at their times: a word as the tape fires, a burst on the touch, peanuts at each heave", () => {
    if (fire === undefined) return
    expect(kinds(fire.ms + 10)).toEqual(["word"])
    expect(kinds(act.main + 10)).toEqual(["burst"])
    expect(heaves.map((key) => kinds(key.ms + 10))).toEqual([["dust"], ["dust"], ["dust"]])
    expect(kinds(act.end + 2000)).toEqual([])
  })
})

describe("the bite", () => {
  const { act } = bite
  const jaw: Seek.Goal = { _tag: "Touch", part: "flap", on: "pointer", toward: { x: 0, y: -1 }, bite: 6, within: 1.5 }
  const off = (ms: number) => Math.abs(Seek.read([jaw], bite.draw(bite.at(ms)), OPTIONS.size)[0]?.error ?? Infinity)
  const contacts = act.keys.filter((key) => key.contact === true)
  // The release, the last contact; the first heave, the first after the touch.
  const release = contacts[contacts.length - 1]
  const heave = contacts.find((key) => key.ms > act.main)
  const numberAt = (ms: number, path: string) => numberOf(bite.at(ms), path)
  const kinds = (ms: number) => Specs.frameOf(bite.at(ms)).accents.map((each) => each.kind)

  it("shuts the jaw on the pointer's bottom on the contact frame, and keeps it on through both heaves as they drag the pointer", () => {
    expect(bite.plan.problems).toEqual([])
    expect(off(act.main)).toBeLessThan(1.5)
    expect(release).toBeDefined()
    if (release === undefined) return
    const pull = Array.from({ length: Math.floor(((release.ms - act.main) * 60) / 1000) }, (_, i) => act.main + (i * 1000) / 60)
    expect(pull.filter((ms) => off(ms) > 1.5).map((ms) => Math.round(ms - act.main))).toEqual([])
    expect([numberAt(release.ms, "/targets/pointer/dx"), numberAt(release.ms, "/targets/pointer/dy")]).toEqual([expect.closeTo(-40, 2), expect.closeTo(30, 2)])
  })

  it("holds the hit a fifteenth of a second, every number still, its shake shaking him harder than the grapple's", () => {
    heldThrough(bite, [act.main + 20, act.main + 50, act.main + 66])
    expect(shakeAt(bite, act.main + 25)).toBeGreaterThan(1.5 * 0.3)
    expect(shakeAt(bite, act.main + 70)).toBe(0)
  })

  it("lags its flaps none: shut on the contact frame from wide a frame before, and sprung open on the release", () => {
    if (release === undefined) return
    const flapAt = (ms: number) => numberAt(ms, "/model/flaps/left/open")
    expect(flapAt(act.main - 1)).toBeCloseTo(1.8, 6)
    expect(flapAt(act.main)).toBeCloseTo(0, 6)
    expect(flapAt(release.ms - 1)).toBeCloseTo(0, 6)
    expect(flapAt(release.ms)).toBeCloseTo(1.4, 6)
  })

  it("leans over his leading edge for it and is dragged along with it, his bottom on his floor; lets go upright, and is back on his spot as he gets up", () => {
    if (release === undefined) return
    expect(numberAt(act.main, "/model/body/tip")).toBeLessThan(-0.2)
    const floor = Array.from({ length: Math.floor((act.end - act.start) / 10) + 1 }, (_, i) => act.start + i * 10)
    expect(floor.filter((ms) => Math.abs(numberAt(ms, "/place/y") - biteFrom.y) > 1e-9).map((ms) => Math.round(ms - act.main))).toEqual([])
    // Where he stands for the bite, as he looks; dragged the pointer's way until he lets go; back there as he is up.
    const spot = numberAt(act.main - 300, "/place/x")
    expect(numberAt(release.ms, "/place/x") - spot).toBeCloseTo(-40, 1)
    expect(numberAt(release.ms + 120, "/model/body/tip")).toBeCloseTo(0, 6)
    expect(numberAt(act.end, "/place/x")).toBeCloseTo(spot, 6)
  })

  it("leaves the kit's sparks at their times: a burst and a word on the touch, peanuts at the first heave", () => {
    if (heave === undefined) return
    expect(kinds(act.main + 10)).toEqual(["burst", "word"])
    expect(kinds(heave.ms + 10)).toEqual(["burst", "word", "dust"])
    expect(kinds(act.end + 2000)).toEqual([])
  })
})

/** A key's state at a time, none where no key is. */
const keyAt = (figure: typeof swallow, ms: number) => figure.act.keys.find((key) => Math.abs(key.ms - ms) < 1e-6)?.state

describe("the read", () => {
  const { act } = reading
  const U = Perform.unitOf({ model: readStand.model, scale: 0.3 })
  // His own time, the kit's: the beam on at 360 ms, each line swept at one speed and the way back to the next in 100,
  // the spread to the touch 140 ms after the last line ends.
  const tb = 360 * Perform.TEMPO.calm.time
  const sweep = Perform.clamp(answer.width / (5 * U), 0.32, 0.9) * Perform.TEMPO.calm.time * 1000
  const lineAt = (i: number) => tb + 140 + i * (sweep + 100)
  const tc = lineAt(2) + 140
  const own = (ms: number) => act.main + ms - tc
  const numberAt = (ms: number, path: string) => numberOf(keyAt(reading, own(ms)), path)
  const beam: Seek.Goal = { _tag: "Touch", part: "beam.line", on: "answer", within: 1 }
  const off = (ms: number) => Math.abs(Seek.read([beam], reading.draw(reading.at(ms)), OPTIONS.size)[0]?.error ?? Infinity)

  it("lights the answer on the contact frame, his beam's drawn line on its drawn box and spread over the whole of it, a select and a bip! on it", () => {
    expect(reading.plan.problems).toEqual([])
    expect(off(act.main)).toBeLessThan(1)
    expect(numberAt(tc, "/model/beam/spread")).toBeCloseTo(Perform.clamp((answer.width * 0.5) / U, 0.1, 4), 6)
    expect(kindsAt(reading, act.main + 10)).toEqual(["select", "word"])
    expect(kindsAt(reading, act.main + 500)).toEqual(["select"])
  })

  it("brings his beam on over 120 ms, and sweeps each line from its start to its end at one speed, his eyes on it", () => {
    expect([tb, tb + 60, tb + 120].map((ms) => numberAt(ms, "/model/beam/on"))).toEqual([0, 0.5, 1])
    // Along the second line, standing still: the beam's end in even steps at the sweep's quarters, at one height.
    const along = [0, 0.25, 0.5, 0.75, 1].map((k) => lineAt(1) + sweep * k)
    const xs = along.map((ms) => numberAt(ms, "/model/beam/x"))
    for (let i = 1; i < 4; i++) expect((xs[i + 1] ?? 0) - (xs[i] ?? 0)).toBeCloseTo((xs[1] ?? 0) - (xs[0] ?? 0), 6)
    expect(new Set(along.map((ms) => numberAt(ms, "/model/beam/y").toFixed(9))).size).toBe(1)
    // His eyes on the beam's end, turning further his way as it goes away from him.
    const gazes = along.map((ms) => numberAt(ms, "/model/eyes/gazeX"))
    expect(Math.min(...gazes)).toBeGreaterThan(0.75)
    for (let i = 1; i < gazes.length; i++) expect(gazes[i]).toBeGreaterThan(gazes[i - 1] ?? 1)
  })

  it("squashes glad on the touch and stretches, then his beam goes off and his eyes come back, and he rocks to rest by the kit's own rock, 0.03 radians at most", () => {
    expect(squashAt(reading, act.main)).toBeCloseTo(0.94, 6)
    expect(squashAt(reading, own(tc + 220))).toBeCloseTo(1.04, 6)
    expect([numberAt(tc + 420, "/model/eyes/gazeX"), numberAt(tc + 420, "/model/eyes/gazeY"), numberAt(tc + 450, "/model/beam/on")]).toEqual([0, 0, 0])
    const rock = rockOf(reading, readStand.model, own(tc + 300), 0.03, 1)
    expect(rock.off).toEqual([])
    expect(rock.widest).toBeCloseTo(0.03, 3)
  })

  // Onsite's page eases him out of the model he is in over its blend of 120 ms, where the kit's own join takes 100: a
  // read joined over 100 stops his mouth dead 150 ms in, as the film's measure reads it against the page's kit.
  it("eases out of the model he is planned from over the page's blend with no dead stop as he turns to it", () => {
    for (const part of ["body.front", "flap.left", "flap.right", "eye.left.pupil", "mouth"]) expect([part, deadStops(reading, part, act.start, act.start + 400)]).toEqual([part, []])
  })
})

describe("the wait", () => {
  const { act } = waiting
  // His own time, the kit's, from his mark: a beat each 950 ms from 400, by his seed a look, a yawn and a rock; asleep at 4 s.
  const numberAt = (figure: typeof swallow, ms: number, path: string) => numberOf(keyAt(figure, act.main + ms), path)

  it("glances about, his eyes on a point over him to one side in a frame and back in a frame, as his face eases curious and out", () => {
    const gaze = (ms: number) => [numberAt(waiting, ms, "/model/eyes/gazeX"), numberAt(waiting, ms, "/model/eyes/gazeY")]
    expect(gaze(399)).toEqual([0, 0])
    const [x, y] = gaze(400)
    expect([x, y]).toEqual(gaze(1064))
    expect(x).toBeLessThan(-0.9)
    expect(y).toBeLessThan(0)
    expect(gaze(1065)).toEqual([0, 0])
    expect(numberAt(waiting, 400, "/model/eyes/left/open")).toBe(1)
    expect(numberAt(waiting, 520, "/model/eyes/left/open")).toBeCloseTo(1.15, 6)
    for (const ms of [399, 400, 1064, 1065]) expect(act.keys.find((key) => Math.abs(key.ms - act.main - ms) < 1e-6)?.contact).toBe(true)
  })

  it("teeters, alarmed, where the edge he stands on ends near him, in place of the look", () => {
    const near = waitFor({ x0: 852, x1: 1264, y: 788 })
    expect([numberAt(near, 540, "/model/body/tip"), numberAt(near, 540, "/model/body/rack")]).toEqual([0.18, -0.12])
    expect(numberAt(near, 820, "/model/body/tip")).toBeCloseTo(-0.05, 9)
    expect(numberAt(near, 1100, "/model/body/tip")).toBe(0)
    expect(numberAt(near, 400, "/model/eyes/gazeX")).toBe(0)
  })

  it("yawns, his eyes shut and his mouth wide, bored after it, and rocks on his edges by the kit's own rock, 0.07 radians at most", () => {
    expect([numberAt(waiting, 1650, "/model/mouth/open"), numberAt(waiting, 1650, "/model/eyes/left/open")]).toEqual([0.9, 0.04])
    expect(numberAt(waiting, 2200, "/model/eyes/left/open")).toBeCloseTo(0.32, 6)
    const rock = rockOf(waiting, waitStand.model, act.main + 2300, 0.07, -1)
    expect(rock.off).toEqual([])
    expect(rock.widest).toBeCloseTo(0.07, 3)
  })

  it("falls asleep at four seconds, squashed a little and his flaps loose, breathing slow and deep, his Zs over him", () => {
    expect(squashAt(waiting, act.main + 4600)).toBeCloseTo(0.97, 6)
    expect(numberAt(waiting, 4600, "/model/flaps/left/open")).toBeCloseTo(0.3, 1)
    expect(act.keys.find((key) => Math.abs(key.ms - act.main - 4600) < 1e-6)?.breathe).toEqual({ path: "/model/body/squash", by: 0.03 * 0.97, hz: 1 / 2.2 })
    expect([4300, 4500, 6200, 8000].map((ms) => Specs.frameOf(waiting.at(act.main + ms)).emote?.kind)).toEqual([undefined, "zzz", "zzz", undefined])
  })

  it("never leaves his spot or his floor, and touches nothing", () => {
    for (let ms = act.start; ms <= act.end; ms += 50) expect([numberOf(waiting.at(ms), "/place/x"), numberOf(waiting.at(ms), "/place/y"), waiting.at(ms).floor]).toEqual([waitAt.x, waitAt.y, waitAt.y])
    expect(act.keys.every((key) => key.readings.length === 0)).toBe(true)
  })
})

describe("the leave", () => {
  const { act } = leaving
  const U = Perform.unitOf({ model: leaveStand.model, scale: 0.3 })
  // His own time, the kit's: the thump at 450 ms, held 67, the slide from 1120 for as long as the way is far.
  const tc = 450 * Perform.TEMPO.calm.time
  const ts = tc + 550 * Perform.TEMPO.calm.time
  const go = 300 + ((leaveTo.x - leaveFrom.x) / (22 * U)) * 1000
  const own = (ms: number) => act.main + ms - tc + (ms > tc ? 67 : 0)
  const xAt = (ms: number) => numberOf(leaving.at(ms), "/place/x")

  it("thumps a postmark onto him on the touch, scrunched and squashed, the picture held two frames and shaken, a burst over him", () => {
    expect(squashAt(leaving, act.main)).toBeCloseTo(0.84, 6)
    const hit = leaving.at(act.main)
    const moving = new Set([...(act.follow ?? []).map((follow) => follow.path), "/model/body/squash"])
    for (const ms of [act.main + 20, act.main + 50, act.main + 66])
      for (const path of numbersIn(hit).filter((path) => !moving.has(path))) expect(Math.abs(numberOf(leaving.at(ms), path) - numberOf(hit, path))).toBeLessThan(1e-9)
    expect(shakeAt(leaving, act.main + 25)).toBeGreaterThan(0.5)
    expect(shakeAt(leaving, act.main + 80)).toBe(0)
    expect(kindsAt(leaving, act.main - 10)).toEqual([])
    expect(kindsAt(leaving, act.main + 10)).toEqual(["postmark", "burst"])
  })

  it("slides off along his floor to where he goes, faster as he goes and at full speed to its end, speed lines behind him", () => {
    expect(xAt(own(ts + 100))).toBeCloseTo(leaveFrom.x, 6)
    expect(xAt(act.end)).toBeCloseTo(leaveTo.x, 6)
    for (let ms = act.start; ms <= act.end; ms += 50) expect(numberOf(leaving.at(ms), "/place/y")).toBe(leaveFrom.y)
    const speed = (ms: number) => Math.abs(xAt(ms + 1000 / 60) - xAt(ms)) * 60
    const slide = Array.from({ length: Math.floor((go * 60) / 1000) }, (_, i) => own(ts + 120) + (i * 1000) / 60)
    const top = Math.max(...slide.map(speed))
    expect(speed(act.end - 1000 / 60)).toBeGreaterThan(0.95 * top)
    expect(speed(own(ts + 120 + go / 4))).toBeLessThan(top / 3)
    expect(act.keys.at(-1)?.contact).toBe(true)
    expect(kindsAt(leaving, own(ts + 120 + go * 0.6))).toContain("speed")
  })

  it("leans into the way he goes and back laughing as he slides, his flaps loose and fluttering, the right one a beat ahead", () => {
    expect(numberOf(keyAt(leaving, own(ts - 20)), "/model/body/rack")).toBeCloseTo(0.1, 6)
    expect(numberOf(keyAt(leaving, own(ts + 240)), "/model/body/rack")).toBeCloseTo(-0.28, 6)
    const flutters = act.keys.flatMap((key) => (key.breathe === undefined || key.breathe.path === "/model/body/squash" ? [] : [[Math.round(key.ms - act.main), key.breathe.path]]))
    expect(flutters).toEqual([[Math.round(own(ts - 50) - act.main), "/model/flaps/right/open"], [Math.round(own(ts) - act.main), "/model/flaps/left/open"]])
  })
})

describe("onsite's press and travel", () => {
  const body = (on: string): Seek.Goal => ({ _tag: "Touch", part: "body", on, toward: { x: 0, y: 1 }, within: 1 })
  const off = (figure: typeof swallow, on: string, ms: number) => Math.abs(Seek.read([body(on)], figure.draw(figure.at(ms)), OPTIONS.size)[0]?.error ?? Infinity)

  it("presses a field he stands level with as the slam does a card, landing on it on the contact frame, his drawn bottom on its drawn top", () => {
    expect(pressing.plan.problems).toEqual([])
    expect(off(pressing, "field", pressing.act.main)).toBeLessThan(1)
    expect(off(pressing, "field", pressing.act.main - 1000 / 60)).toBeGreaterThan(1)
  })

  // Onsite's press on a stamp beside him: an air under 425 ms put the look's key, a frame before the landing, before
  // the spread's, 4% of the air before it, and the plan refused the act.
  it("keeps its keys in time order however short its air, as on a stamp right beside him", () => {
    const stamp = pressed({ x: 445, y: 192.875 }, { x: 451, y: 184.875, width: 12, height: 12 })
    expect(stamp.plan.problems).toEqual([])
    expect(off(stamp, "field", stamp.act.main)).toBeLessThan(1)
  })

  it("travels to another floor as the kit's travel does there, by its hop: off the floor in the air and down on the other on the contact frame", () => {
    expect(Moves.travel({ model: travelStand.model, scale: 0.3 }, { from: travelFrom, to: travelTo }).name).toBe("hop")
    expect(travelling.plan.problems).toEqual([])
    expect(travelling.act.keys.some((key) => key.state.floor === null)).toBe(true)
    const landing = travelling.at(travelling.act.main)
    expect([numberOf(landing, "/place/x"), numberOf(landing, "/place/y"), landing.floor]).toEqual([travelTo.x, travelTo.y, travelTo.y])
  })
})

describe("a frame drawn from the state alone", () => {
  it("reads the targets posed, the accents alive at the clock with their ages, the shake, the trail and the emote", () => {
    const start = Specs.startOf(actor, { x: 80, y: 340 }, 1, { tile: chip })
    const sparks: ReadonlyArray<Specs.Spark> = [
      { kind: "burst", t: 1000, life: 300, at: { x: 360, y: 300 }, size: 40 },
      { kind: "word", t: 1000, life: 700, at: { x: 300, y: 260 }, size: 20, text: "THUMP!" },
      { kind: "postmark", t: 1000, at: { x: 360, y: 320 }, size: 30 },
      { kind: "shake", t: 1000, life: 100, by: 2 },
      { kind: "trail", t: 600, life: 500 },
      { kind: "emote", t: 1100, life: 900, emote: "sparkle" }
    ]
    const state: State = { ...start, sparks, clock: 1050, targets: { tile: { box: chip, dx: 0, dy: 5.6, sx: 1.12, sy: 0.72, turn: 0 } } }
    const frame = Specs.frameOf(state)
    expect(frame.t).toBe(1.05)
    expect(frame.targets).toEqual([{ t: 1.05, target: "tile", dx: 0, dy: 5.6, sx: 1.12, sy: 0.72, rotate: 0, origin: { x: 360, y: 320 } }])
    // The burst and the word are 50 ms in; the postmark, which has no life, is drawn grown, as a mark left.
    expect(frame.accents.map((each) => [each.kind, each.age, each.life])).toEqual([["burst", 0.05, 0.3], ["word", 0.05, 0.7], ["postmark", 1, 1]])
    expect(Math.hypot(frame.shake.x, frame.shake.y)).toBeCloseTo(0.5, 6)
    expect(frame.trail).toBe(1)
    expect(frame.emote).toBeUndefined()
    const later = Specs.frameOf({ ...state, clock: 1550 })
    expect(later.accents.map((each) => each.kind)).toEqual(["word", "postmark"])
    expect(later.shake).toEqual({ x: 0, y: 0 })
    expect(later.trail).toBe(0)
    expect(later.emote).toEqual({ kind: "sparkle", p: 0.5, dur: 0.9 })
    // The goals' drawing has the tile posed under him and none of the sparks; the page's has the sparks too.
    const drawn = Specs.drawOf(OPTIONS)(state)
    expect(drawn.marks[0]?.id).toBe("tile")
    expect(drawn.marks.some((each) => each.id.includes("accent"))).toBe(false)
    expect(Specs.pictureAt(() => state, 1050, OPTIONS).marks.filter((each) => each.id.includes("accent")).length).toBeGreaterThan(0)
  })
})
