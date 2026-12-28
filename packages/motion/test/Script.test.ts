/**
 * The motion core from outside (DESIGN-3 §6, §7, §12, §16): a script of facts planned for a small test actor against
 * a fixed page. Contacts land on their frames by construction; slack is a hold before the move, a shortfall comes out
 * of the keys that may give, and what can't fit is a Problem; a line seeks by replay; layers run alongside; idle is
 * seeded by its hold; mistakes are Problems, never failures.
 */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Mix from "@effect-diagram/motion/Mix"
import * as Move from "@effect-diagram/motion/Move"
import * as Page from "@effect-diagram/motion/Page"
import * as Pose from "@effect-diagram/motion/Pose"
import type * as Position from "@effect-diagram/motion/Position"
import * as Script from "@effect-diagram/motion/Script"
import * as ScriptTesting from "@effect-diagram/motion/ScriptTesting"
import * as View from "@effect-diagram/motion/View"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as Rational from "effect/Rational"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { blinking, dot, page, rest, State } from "./script-actor.ts"

const at30 = Effect.provideService(Script.FrameRate, Rational.makeUnsafe(30n, 1n))
const frameTime = (i: number, num = 30n, den = 1n) => Number(BigInt(i) * 1000n * den) / Number(num)
const codes = <S, R>(line: Script.Line<S, R>) => Array.map(line.problems, (p) => p.code)
const same = Schema.toEquivalence(State)

layer(Page.layerOf(page))("Script.plan", (it) => {
  it.effect("a press's contact lands on the first frame at or after its time, drawn as the contact key", () =>
    Effect.gen(function*() {
      const script = Script.make([
        Script.at(700, Script.Arrived.make({ on: "headline" })),
        Script.at(4510, Script.Pressed.make({ part: "copy", id: "call-1" }))
      ])
      const line = yield* Script.plan(script, dot, rest)
      expect(codes(line)).toEqual([])
      const [contact] = line.contacts
      // 4510 ms at 30 fps is frame 135.3: the first frame at or after it is 136, at 4533.33 ms.
      expect(contact?.frame).toBe(136)
      expect(Duration.equals(contact?.time ?? Duration.zero, Duration.millis(frameTime(136)))).toBe(true)
      expect(contact?.fact._tag).toBe("Pressed")
      expect(contact?.with).toBe("foot")
      expect(contact?.point).toBeDefined()
      expect(contact?.force).toBeGreaterThan(0)
      const pressed = Array.findFirst(line.moments, (m) => m.name === "contact")
      expect(Option.map(pressed, (m) => m.id)).toEqual(Option.some("call-1"))
      // The state drawn on the contact frame is the contact key: the foot down, squashed.
      const drawn = yield* line.at(frameTime(136))
      expect(drawn.squash).toBeCloseTo(-0.3, 10)
      expect(drawn.presses).toBe(1)
    }).pipe(at30))

  it.effect("a move names the part it arrives over or beside before the surface it stands on: what a camera frames", () =>
    Effect.gen(function*() {
      const script = Script.make([
        Script.at(700, Script.Arrived.make({ on: "headline" })),
        Script.at(3000, Script.Arrived.make({ on: "deep", near: "copy" })),
        Script.at(6000, Script.Arrived.make({ on: "headline", over: "copy" }))
      ])
      const line = yield* Script.plan(script, dot, rest)
      expect(codes(line)).toEqual([])
      expect(Array.map(line.spans, (s) => s.part)).toEqual(["headline", "copy", "copy"])
    }).pipe(at30))

  it.effect("slack goes to a hold before the move: the actor waits, then goes", () =>
    Effect.gen(function*() {
      const line = yield* Script.plan(Script.make([Script.at(3000, Script.Arrived.make({ on: "copy" }))]), dot, rest)
      // The hop takes 120 + 360 ms to its touchdown, pinned at 3000: it leaves at 2520.
      const before = yield* line.at(2500)
      expect(same(before, rest)).toBe(true)
      const landed = Option.getOrThrow(Array.findFirst(line.moments, (m) => m.name === "touchdown"))
      expect(Duration.toMillis(landed.time)).toBe(3000)
      expect(landed.pinned).toBe(true)
      const takeoff = Option.getOrThrow(Array.findFirst(line.moments, (m) => m.name === "takeoff"))
      expect(Duration.toMillis(takeoff.time)).toBeCloseTo(2640, 6)
    }))

  it.effect("a shortfall comes out of the keys that may give, and what can't fit is script/no-room", () =>
    Effect.gen(function*() {
      // Room of 300 ms for a hop of 480 to its touchdown, which gives down to 260: it lands on time, squeezed.
      const squeezed = yield* Script.plan(
        Script.make([Script.at(300, Script.Arrived.make({ on: "copy" }))]),
        dot,
        rest
      )
      expect(codes(squeezed)).toEqual([])
      const touch = Option.getOrThrow(Array.findFirst(squeezed.moments, (m) => m.name === "touchdown"))
      expect(Duration.toMillis(touch.time)).toBe(300)
      // Room of 100 ms: the least it can do is 260, so it lands 160 ms late, and says so.
      const late = yield* Script.plan(Script.make([Script.at(100, Script.Arrived.make({ on: "copy" }))]), dot, rest)
      expect(codes(late)).toEqual(["script/no-room"])
      expect(late.problems[0]?.expected).toEqual({ late: 160, keys: ["takeoff", "touchdown"] })
    }))

  it.effect("mistakes are Problems at their facts, and the line plans what it can", () =>
    Effect.gen(function*() {
      const script = Script.make([
        Script.at(500, Script.Arrived.make({ on: "nowhere" })),
        Script.at(900, Script.Posed.make({ name: "smug" })),
        Script.at(1500, Script.Arrived.make({ on: "copy", by: "teleport" })),
        Script.at(1200, Script.Posed.make({ name: "happy" })),
        Script.after(Script.Pressed.make({ part: "copy" }))
      ])
      const line = yield* Script.plan(script, dot, rest)
      expect(codes(line)).toEqual([
        "script/unknown-part",
        "script/unknown-pose",
        "script/unknown-way",
        "script/pin-order"
      ])
      expect(Array.map(line.problems, (p) => p.at)).toEqual(["/0", "/1", "/2", "/3"])
      // The unknown way fell back to the blend; the press after it still lands.
      expect(line.contacts.length).toBe(1)
      expect(line.states[4]?.presses).toBe(1)
    }))

  it.effect("a fact on a word the narration never says is a Problem that names the word", () =>
    Effect.gen(function*() {
      const script = Script.make([
        Script.onWord("Copy", Script.Arrived.make({ on: "copy" })),
        Script.onWord("happily", Script.Posed.make({ name: "happy" }))
      ])
      const line = yield* Script.plan(script, dot, rest, { narration: [{ word: "copy", time: 3000 }] })
      expect(codes(line)).toEqual(["script/unknown-word"])
      expect(line.problems[0]?.at).toBe("/1")
      expect(line.problems[0]?.message).toContain("happily")
    }))

  it.effect("a fact on a word said more than once lands on the use it names, by line or by place", () =>
    Effect.gen(function*() {
      const narration = [
        { line: "L01", word: "copy", time: 3000 },
        { line: "L02", word: "Copy", time: 6000 },
        { line: "L02", word: "copy", time: 9000 }
      ]
      const press = Script.Pressed.make({ part: "copy" })
      const on = (cue: Position.Cue) => Script.plan(Script.make([Script.onWord(cue, press)]), dot, rest, { narration })
      const landed = (line: Effect.Success<ReturnType<typeof on>>) =>
        Array.map(line.contacts, (c) => Duration.toMillis(c.time))
      const second = yield* on({ line: "L02", word: "copy" })
      // Case aside, line L02 says it twice: the first of them, and a Problem.
      expect([landed(second), codes(second)]).toEqual([[6000], ["script/ambiguous-word"]])
      expect(second.problems[0]?.expected).toEqual(["line L02, nth 1, at 6000 ms", "line L02, nth 2, at 9000 ms"])
      const third = yield* on({ line: "L02", word: "copy", nth: 2 })
      expect([landed(third), codes(third)]).toEqual([[9000], []])
      const none = yield* on({ word: "copy", nth: 4 })
      expect(codes(none)).toEqual(["script/unknown-word"])
      expect(none.problems[0]?.message).toBe("The narration says copy 3 times, not 4.")
      // The same as JSON, which an agent writes.
      const read = Script.decode(Script.Fact)({
        entries: [{ word: { line: "L01", word: "copy" }, fact: { _tag: "Pressed", part: "copy" } }]
      })
      const first = yield* Script.plan(Result.getOrThrow(read), dot, rest, { narration })
      expect([landed(first), codes(first)]).toEqual([[3000], []])
    }))

  it.effect("a line seeks by replay: the same state at a time, whichever order it is asked", () =>
    Effect.gen(function*() {
      const script = Script.make([
        Script.at(600, Script.Arrived.make({ on: "headline" })),
        Script.at(1400, Script.Posed.make({ name: "happy" })),
        Script.at(2400, Script.Arrived.make({ on: "command" })),
        Script.at(3100, Script.Pressed.make({ part: "copy", clicks: 2 }))
      ])
      const line = yield* Script.plan(script, blinking, rest)
      const times = Array.map(Array.range(0, 40), (i) => i * 97.3)
      const forward = yield* Effect.forEach(times, (t) => line.at(t), { concurrency: 1 })
      const backward = yield* Effect.forEach(Array.reverse(times), (t) => line.at(t), { concurrency: 1 })
      expect(forward).toEqual(Array.reverse(backward))
      expect(line.states[3]?.presses).toBe(2)
    }))

  it.effect("idle is seeded by its hold: the same time gives the same draw, another hold another", () =>
    Effect.gen(function*() {
      const script = Script.make([Script.at(2000, Script.Arrived.make({ on: "copy" }))])
      const line = yield* Script.plan(script, blinking, rest)
      const a = yield* line.at(500)
      const b = yield* line.at(500)
      expect(a.blink).toBe(b.blink)
      const later = yield* line.at(5000)
      // After the hop, a new hold: its draws are its own.
      expect(Math.trunc(later.blink * 1e3)).not.toBe(Math.trunc(a.blink * 1e3))
    }))
})

layer(Page.layerOf(page))("Script.plan", (it) => {
  it.effect("a rider is given its ground while it holds, at the line's time, and not in its own moves", () =>
    Effect.gen(function*() {
      const scrolls = Script.make([Script.at(1500, Script.Scrolled.make({ to: "deep" }))])
      const scroll = yield* Script.plan(scrolls, View.scroller(), View.top)
      // The dot leans by how high the ground stands: the page moved up by the scroll.
      const leaning: Script.Actor<State> = {
        ...dot,
        ride: (state, ground, time) => Effect.map(ground.at(time), (p) => ({ ...state, lean: p.y }))
      }
      const script = Script.make([Script.at(4000, Script.Arrived.make({ on: "copy" }))])
      const line = yield* Script.plan(script, Script.riding(leaning, scroll), rest)
      expect(codes(line)).toEqual([])
      const pageY = (t: number) => Effect.map(scroll.at(t), (y) => -y)
      expect(yield* pageY(1500)).toBeLessThan(-100)
      // Held before the hop: the ground at each time, as it moves and once it has stopped.
      for (const t of [1000, 1200, 1500, 2500]) expect((yield* line.at(t)).lean).toBeCloseTo(yield* pageY(t), 10)
      // In the hop the manner's keys move it: it leaves leaning as it was and lands upright, the page long still.
      const hop = line.spans[0]
      const mid = hop === undefined ? 0 : (Duration.toMillis(hop.start) + Duration.toMillis(hop.end)) / 2
      expect((yield* line.at(mid)).lean).not.toBeCloseTo(yield* pageY(mid), 1)
      expect((yield* line.at(6000)).lean).toBeCloseTo(yield* pageY(6000), 10)
      // Data-last the same, and without a ground the ride is never asked.
      const piped = yield* Script.plan(script, Script.riding(scroll)(leaning), rest)
      expect((yield* piped.at(1200)).lean).toBe((yield* line.at(1200)).lean)
      expect((yield* (yield* Script.plan(script, leaning, rest)).at(1200)).lean).toBe(0)
      // A key's time shows the ride too, so the keys law is not one a rider is held to: it checks none.
      const laws = yield* ScriptTesting.laws(Script.riding(leaning, scroll), { runs: 5, seed: 7 })
      expect(Array.filter(laws, (r) => !r.ok)).toEqual([])
      expect(Array.findFirst(laws, (r) => r.law === "keys")).toEqual(Option.some({ law: "keys", ok: true, checked: 0 }))
    }).pipe(at30))

  it.effect("a layer runs alongside: a face posed mid-hop changes without holding up the body", () =>
    Effect.gen(function*() {
      const script = Script.make([
        Script.at(1000, Script.Arrived.make({ on: "copy" })),
        Script.at(800, Script.Posed.make({ name: "happy" }))
      ])
      // The pose is pinned before the arrival: out of order, so it comes after, as a Problem says.
      const ordered = yield* Script.plan(script, dot, rest)
      expect(codes(ordered)).toEqual(["script/pin-order"])
      const line = yield* Script.plan(
        Script.make([
          Script.at(1000, Script.Arrived.make({ on: "copy" })),
          Script.at(1100, Script.Posed.make({ name: "happy" })),
          Script.at(1250, Script.Arrived.make({ on: "command" }))
        ]),
        dot,
        rest
      )
      expect(codes(line)).toEqual(["script/no-room"])
      const face = yield* line.at(1400)
      expect(face.face).toBe("happy")
      // The body's second hop starts when its own room allows, not when the face's blend ends.
      const midHop = yield* line.at(1150)
      expect(midHop.x).not.toBe(Option.getOrThrow(Array.last(line.states)).x)
    }))

  it.effect("a layer whose keys are named like the body's moments lands them there, however the body was fitted", () =>
    Effect.gen(function*() {
      // A hop that also moves a layer: its keys named like the body's, and one after the touchdown.
      const blink = Move.track(Optic.id<State>().key("blink"), "blink")
      const hopping: Script.Actor<State> = {
        ...dot,
        manner: (from, to, room) =>
          Effect.map(dot.manner(from, to, room), (move) =>
            Move.alongside(
              move,
              Move.layer(blink, [
                Move.key({ ...to, blink: 0.5 }, { length: 100 }),
                Move.key({ ...to, blink: 1 }, { name: "takeoff", length: 50 }),
                Move.key({ ...to, blink: 0.2 }, { name: "touchdown", length: 300 }),
                Move.key({ ...to, blink: 0 }, { length: 150 })
              ])
            ))
      }
      // Room of 300 ms for a hop of 480 to its touchdown: the body's keys are squeezed.
      const line = yield* Script.plan(Script.make([Script.at(300, Script.Arrived.make({ on: "copy" }))]), hopping, rest)
      expect(codes(line)).toEqual([])
      const moment = (name: string) =>
        Duration.toMillis(Option.getOrThrow(Array.findFirst(line.moments, (m) => m.name === name)).time)
      const takeoff = moment("takeoff")
      const touchdown = moment("touchdown")
      expect(touchdown).toBe(300)
      expect((yield* line.at(takeoff)).blink).toBeCloseTo(1, 9)
      expect((yield* line.at(touchdown)).blink).toBeCloseTo(0.2, 9)
      // The key after the touchdown keeps its own length.
      expect((yield* line.at(touchdown + 150)).blink).toBeCloseTo(0, 9)
      expect((yield* line.at(touchdown + 75)).blink).toBeGreaterThan(0)
    }))

  it.effect("frames on a rational rate: 30000/1001 is exact", () =>
    Effect.gen(function*() {
      const line = yield* Script.plan(
        Script.make([Script.at(10_000, Script.Pressed.make({ part: "play" }))]),
        dot,
        rest
      ).pipe(Effect.provideService(Script.FrameRate, Rational.makeUnsafe(30000n, 1001n)))
      const [contact] = line.contacts
      // 10 s at 29.97 fps is frame 299.7: frame 300, at 300 × 1001 / 30 ms.
      expect(contact?.frame).toBe(300)
      expect(Duration.equals(contact?.time ?? Duration.zero, Duration.millis(frameTime(300, 30000n, 1001n)))).toBe(true)
    }))

  it.effect("the library's laws hold for the test actor", () =>
    Effect.gen(function*() {
      // Facts on the page's own parts and the actor's own poses: a fact about a part that isn't there is a
      // Problem, which the laws allow, but they say more when the facts can land.
      const facts = Schema.Union([
        Schema.Struct({ _tag: Schema.tag("Arrived"), on: Schema.Literals(["headline", "copy", "command", "play"]) }),
        Schema.Struct({ _tag: Schema.tag("Pressed"), part: Schema.Literals(["copy", "play"]) }),
        Schema.Struct({ _tag: Schema.tag("Posed"), name: Schema.Literals(["rest", "happy", "wince"]) })
      ])
      const results = yield* ScriptTesting.laws(dot, { runs: 25, seed: 7, facts: Arbitrary.schema(facts) })
      expect(Array.filter(results, (r) => !r.ok)).toEqual([])
      expect(Array.map(results, (r) => r.law)).toEqual(["mix", "move", "seek", "frames", "keys"])
    }))
})

describe("Mix", () => {
  const mixer = Mix.fromSchema(State)
  it("reads the numbers off the Schema: integers and literals step, an angle goes the short way round", () => {
    expect(mixer.paths).toEqual([["x"], ["y"], ["squash"], ["lean"], ["turn"], ["blink"]])
    const a = { ...rest, turn: 350, presses: 1, face: "rest" as const }
    const b = { ...rest, turn: 10, presses: 3, face: "happy" as const }
    const mid = mixer.mix(a, b, 0.25)
    expect(mid.turn).toBeCloseTo(355, 10)
    expect(mid.presses).toBe(1)
    expect(mid.face).toBe("rest")
    expect(mixer.mix(a, b, 0.75).face).toBe("happy")
  })

  it("an optional key neither side has stays absent, so the blend is a state and every number blends", () => {
    const Shaded = Schema.Struct({
      x: Schema.Finite,
      shade: Schema.optionalKey(Schema.Struct({ alpha: Schema.Finite }))
    })
    const shaded = Mix.fromSchema(Shaded)
    expect(shaded.mix({ x: 0 }, { x: 10 }, 0.25)).toStrictEqual({ x: 2.5 })
    expect(shaded.mix({ x: 0, shade: { alpha: 1 } }, { x: 10 }, 0.25)).toStrictEqual({ x: 2.5, shade: { alpha: 1 } })
    expect(shaded.mix({ x: 0, shade: { alpha: 1 } }, { x: 10 }, 0.75)).toStrictEqual({ x: 7.5 })
  })

  it.effect("an arc leaves the first key and lands on the second, rising above both", () =>
    Effect.gen(function*() {
      const arc = Mix.arc(3000)
      const p = (share: number) => ({ share, length: Duration.millis(600), velocity: { x: 0, y: 0 } })
      const from = { x: 0, y: 500 }
      const to = { x: 300, y: 600 }
      expect(yield* arc.at(from, to, p(0))).toEqual(from)
      expect(yield* arc.at(from, to, p(1))).toEqual(to)
      const tops = yield* Effect.forEach(Array.map(Array.range(1, 19), (i) => i / 20), (s) => arc.at(from, to, p(s)), {
        concurrency: 1
      })
      expect(Array.some(tops, (q) => q.y < 500)).toBe(true)
      expect(tops[9]?.x).toBeCloseTo(150, 10)
    }))

  it.effect("a flight split into keys on its parabola follows that one parabola, falling segments too", () =>
    Effect.gen(function*() {
      const g = 3000
      const arc = Mix.arc(g)
      // One flight of 0.6 s from (0, 500) to (300, 600), and the same flight cut at 0.2 s and 0.45 s.
      const whole = (t: number) =>
        arc.at({ x: 0, y: 500 }, { x: 300, y: 600 }, {
          share: t / 0.6,
          length: Duration.millis(600),
          velocity: { x: 0, y: 0 }
        })
      const cuts = [0, 0.2, 0.45, 0.6]
      const points = yield* Effect.forEach(cuts, whole, { concurrency: 1 })
      for (let i = 0; i < cuts.length - 1; i++) {
        const t0 = cuts[i]!
        const t1 = cuts[i + 1]!
        const a = points[i]!
        const b = points[i + 1]!
        for (const share of [0.25, 0.5, 0.75]) {
          const part = yield* arc.at(a, b, { share, length: Duration.millis((t1 - t0) * 1000), velocity: a })
          const once = yield* whole(t0 + share * (t1 - t0))
          expect(part.x).toBeCloseTo(once.x, 6)
          expect(part.y).toBeCloseTo(once.y, 6)
        }
      }
    }))

  it.effect("a spring lands on the key exactly, ringing past it on the way", () =>
    Effect.gen(function*() {
      const spring = Mix.spring(mixer, { frequency: 3, damping: 0.3 })
      const velocity = Mix.still(mixer, rest)
      const p = (share: number) => ({ share, length: Duration.millis(500), velocity })
      const to = { ...rest, x: 100 }
      expect((yield* spring.at(rest, to, p(1))).x).toBe(100)
      const xs = yield* Effect.forEach(Array.map(Array.range(1, 49), (i) => i / 50), (s) => spring.at(rest, to, p(s)), {
        concurrency: 1
      })
      expect(Array.some(xs, (s) => s.x > 100)).toBe(true)
    }))
})

describe("Pose", () => {
  const reducer = Pose.reducer(State)
  it("the empty pose is the identity, a set field wins, an additive one adds, however grouped", () => {
    const a = Pose.make(rest, { lean: 5, face: "happy" })
    const b = Pose.make(rest, { lean: 3 })
    const c = Pose.make(rest, { face: "wince", x: 4 })
    const empty = Pose.empty(rest)
    expect(reducer.combine(a, empty)).toEqual(a)
    expect(reducer.combine(empty, a)).toEqual(a)
    expect(reducer.combine(reducer.combine(a, b), c)).toEqual(reducer.combine(a, reducer.combine(b, c)))
    const resolved = Pose.resolve(reducer, { ...rest, lean: 1 }, [a, b, c])
    expect(resolved.lean).toBe(9)
    expect(resolved.face).toBe("wince")
    expect(resolved.x).toBe(4)
  })
})

describe("Script.decode", () => {
  const decode = Script.decode(Script.Fact)
  it("reads a script from JSON, times in ms, and gives Problems for one that doesn't decode", () => {
    const read = decode({
      entries: [{ at: 700, fact: { _tag: "Arrived", on: "headline" } }, { fact: { _tag: "Pressed", part: "copy" } }]
    })
    expect(Result.isSuccess(read)).toBe(true)
    const bad = decode({ entries: [{ at: "soon", fact: { _tag: "Flew" } }] })
    expect(Result.isFailure(bad)).toBe(true)
  })
})
