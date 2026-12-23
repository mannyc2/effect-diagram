/**
 * The character's parts, each alone (step 14, DESIGN-3 step 4): the rig, its moods poses of the face, and what its
 * drawing clamps; the shapes; the script's checks with their problems; the page edit's policy and undo; the offers
 * replayed from recorded signals; its line, planned and live: facts one after another, their moments in order, a fact
 * told while others play, a cut into a moving fact, and the modes they move it through; and its catalog rows.
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Mix from "effect-diagram/Mix"
import * as Page from "effect-diagram/Page"
import * as Script from "effect-diagram/Script"
import * as ScriptTesting from "effect-diagram/ScriptTesting"
import * as Text from "effect-diagram/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import { guide as gettingStarted } from "../guides/getting-started.ts"
import { actors, type Fact, start, State } from "../src/character/Character.ts"
import * as Doc from "../src/character/Document.ts"
import { type Mode, next, type Signal } from "../src/character/Model.ts"
import * as Offers from "../src/character/Offers.ts"
import { Face, faceOf, moods, NEUTRAL, REST } from "../src/character/Rig.ts"
import * as Steps from "../src/character/Script.ts"
import * as Shapes from "../src/character/Shapes.ts"
import { BODY } from "../src/character/State.ts"
import * as Tour from "../src/character/Tour.ts"
import { exampleFiles, read } from "../src/files.ts"
import { askOf, DROP, isDropAsk, isLandedAsk, isModelAsk } from "../src/islands/dropAsk.ts"

const isFace = Schema.is(Face)
const view = { x: 0, y: 0, width: 1280, height: 800 }
const page = Page.snapshotOf({
  intro: { x: 40, y: 120, width: 720, height: 44 },
  chart: { x: 40, y: 200, width: 400, height: 200 },
  "chart#nodes/a": { x: 60, y: 220, width: 80, height: 40 },
  "chart#nodes/b": { x: 300, y: 220, width: 80, height: 40 },
  // Where a, held, lands when dropped into b, as a live board would place it: its grip at (320, 236).
  "chart#nodes/a into chart#nodes/b": { x: 280, y: 232, width: 80, height: 40 }
}, view)
const known: Steps.Known = {
  anchors: ["intro", "chart", "chart#nodes/a", "chart#nodes/b", "ui:dock"],
  blocks: ["chart"],
  edits: ["e1"]
}

describe("the rig", () => {
  it("lays each mood's pose over the neutral face, and every blend of two faces is a face between them", () => {
    const mixer = Mix.fromSchema(Face)
    expect(faceOf("neutral")).toEqual(NEUTRAL)
    // A pose sets only what its mood names: a curious face keeps the neutral lids.
    expect(faceOf("curious").lid).toBe(NEUTRAL.lid)
    const numbers = (f: Face) => [f.lid, f.brows.lift, f.brows.tilt, f.mouth.open, f.mouth.curve, f.mouth.width]
    for (const a of moods) {
      expect(isFace(faceOf(a))).toBe(true)
      for (const b of moods) {
        for (const w of [0, 0.3, 1]) {
          const x = numbers(faceOf(a))
          const y = numbers(faceOf(b))
          const mixed = numbers(mixer.mix(faceOf(a), faceOf(b), w))
          const within = (v: number, i: number) =>
            Number.between(v, { minimum: Math.min(x[i]!, y[i]!) - 1e-9, maximum: Math.max(x[i]!, y[i]!) + 1e-9 })
          expect(Array.every(mixed, within)).toBe(true)
        }
      }
    }
    const half = mixer.mix(faceOf("neutral"), faceOf("oops"), 0.5)
    expect(half.mouth.open).toBeCloseTo((NEUTRAL.mouth.open + faceOf("oops").mouth.open) / 2)
  })

  it("draws what it reads past its range at the range's end: a blink past shut, an opacity past whole", () => {
    const state = start(view)
    const drawn = (body: Partial<State["body"]>) =>
      Array.map(Shapes.marksOf({ ...state, body: { ...BODY, ...body } }), Shapes.drawnD)
    expect(drawn({ blink: 9 })).toEqual(drawn({ blink: 1 }))
    expect(drawn({ opacity: 9 })).toEqual(drawn({ opacity: 1 }))
    expect(drawn({ arrow: -3 })).toEqual(drawn({ arrow: 0 }))
  })
})

describe("the shapes", () => {
  it("draws the body as a 48-point outline, keeping its area under squash", () => {
    const body = Option.getOrUndefined(
      Array.findFirst(Shapes.marks({ x: 100, y: 100, rig: REST }), (m) => m.id === "ch-body")
    )
    expect(body?._tag).toBe("Path")
    const area = (pts: ReadonlyArray<number>) => {
      let s = 0
      for (let i = 0; i < pts.length; i += 2) {
        const j = (i + 2) % pts.length
        s += pts[i]! * pts[j + 1]! - pts[j]! * pts[i + 1]!
      }
      return Math.abs(s / 2)
    }
    const drawn = (squash: number) => {
      const ms = Shapes.marks({ x: 100, y: 100, rig: { ...REST, squash, keepArea: 1 } })
      return Shapes.drawnPoints(Option.getOrThrow(Array.findFirst(ms, (x) => x.id === "ch-body")))
    }
    // A closed outline's vertices end where they start.
    expect(Shapes.vertices(Shapes.bodyOutline({ x: 0, y: 0, rig: REST })).length / 2 - 1).toBe(Shapes.POINTS)
    const rest = area(drawn(0))
    for (const squash of [-0.4, 0.3]) expect(Math.abs(area(drawn(squash)) - rest) / rest).toBeLessThan(0.05)
  })

  it("fades the face as the body thins under 10 px, and stops at 12 pieces", () => {
    const thin = Shapes.marks({ x: 0, y: 0, rig: { ...REST, radius: 4 } })
    expect(Array.filter(thin, (m) => String.startsWith(m.id, "ch-eye") || m.id === "ch-mouth")).toEqual([])
    const pieces = Array.makeBy(20, (i) => ({ id: `p${i}`, x: i, y: 0, radius: 6 }))
    expect(Shapes.pieceMarks({ x: 0, y: 0, rig: { ...REST, pieces } }).length).toBe(12)
  })

  it("paints one geometry in two looks", () => {
    const ms = Shapes.marks({ x: 60, y: 60, rig: REST })
    const ink = Shapes.stillSvg(ms, "ink", 120, 120)
    const pencil = Shapes.stillSvg(ms, "pencil", 120, 120)
    expect(ink).not.toBe(pencil)
    const d = (svg: string) => Array.map([...String.matchAll(svg, / d="([^"]+)"/g)], (m) => m[1]).length
    expect(d(ink)).toBe(d(pencil))
  })
})

describe("the script", () => {
  const good = {
    steps: [{ _tag: "go", to: "chart" }, { _tag: "point", at: "chart#nodes/a" }, { _tag: "react", kind: "cheer" }]
  }

  it("passes a good script", () => {
    expect(Result.isSuccess(Steps.check(good, known))).toBe(true)
  })

  it("names where a script does not decode", () => {
    const r = Steps.check({ steps: [{ _tag: "go", to: "chart" }, { _tag: "wave" }] }, known)
    expect(Result.isFailure(r) && Array.every(r.failure, (p) => p.code === "does-not-decode")).toBe(true)
    expect(Result.isFailure(r) && Array.some(r.failure, (p) => String.startsWith(p.path, "/steps/1"))).toBe(true)
  })

  it("names an unknown anchor with the closest as its fix, all or nothing", () => {
    const r = Steps.check({ steps: [...good.steps, { _tag: "point", at: "chart#nodes/c" }] }, known)
    expect(Result.isFailure(r) ? r.failure : []).toEqual([{
      code: "unknown-anchor",
      path: "/steps/3/at",
      fix: "closest: chart#nodes/a"
    }])
  })

  it("names an unknown edit or block, a script past 30 s, and an edit on the scroll clock", () => {
    const codes = (input: unknown, tour = false) => {
      const r = tour ? Steps.checkTour(input, known) : Steps.check(input, known)
      return Result.isFailure(r) ? Array.map(r.failure, (p) => p.code) : []
    }
    expect(codes({ steps: [{ _tag: "edit", edit: "e2" }] })).toEqual(["unknown-edit"])
    expect(codes({ steps: [{ _tag: "draw", block: "intro" }] })).toEqual(["unknown-block"])
    expect(codes({ steps: Array.map([1, 2, 3, 4], () => ({ _tag: "wait", ms: 9000 })) })).toEqual(["too-long"])
    expect(codes({ id: "t", title: "T", clock: "scroll", steps: [{ _tag: "edit", edit: "e1" }] }, true)).toEqual([
      "scroll-edit"
    ])
    const split = { _tag: "split", to: ["chart#nodes/a", "chart#nodes/b"] }
    expect(codes({ steps: [split, { _tag: "wait", ms: 200 }, { _tag: "go", to: "intro" }, { _tag: "merge" }] }))
      .toEqual(["split-open"])
    expect(codes({ steps: [split, { _tag: "say", text: "Apart." }] })).toEqual(["split-open"])
    expect(codes({ steps: [split, { _tag: "wait", ms: 200 }, { _tag: "merge" }, { _tag: "go", to: "intro" }] }))
      .toEqual([])
  })
})

describe("a page edit", () => {
  const doc = gettingStarted.page(read)
  const checked = new Set(Array.flatMapNullishOr(doc.blocks, Doc.sourceKey))
  const add = (value: unknown) => ({ words: "Added.", ops: [{ op: "add", path: "/blocks/1", value }] })
  const note = { _tag: "text", id: "added-note", text: "A line of your own." }

  it("applies under the policy, and its inverse puts the page back", () => {
    const after = Doc.apply(doc, add(note), checked)
    expect(Result.isSuccess(after)).toBe(true)
    if (Result.isFailure(after)) return
    expect(after.success.blocks[1]?.id).toBe("added-note")
    expect(Doc.changed(doc, after.success)).toEqual(["added-note"])
    const back = Doc.apply(after.success, Doc.inverse(doc, add(note) as Doc.Edit), checked)
    expect(Result.isSuccess(back) && back.success).toEqual(doc)
    const swap = {
      words: "Swapped.",
      ops: [{ op: "replace", path: "/blocks/1/text", value: "Mine." }, { op: "remove", path: "/blocks/2" }]
    }
    const swapped = Doc.apply(doc, swap, checked)
    if (Result.isFailure(swapped)) throw new Error(swapped.failure)
    const undone = Doc.apply(swapped.success, Doc.inverse(doc, swap as Doc.Edit), checked)
    expect(Result.isSuccess(undone) && undone.success).toEqual(doc)
  })

  it("refuses all of it: another op, a path outside /blocks, 21 ops, a page that no longer decodes, an unchecked diagram", () => {
    const refused = (edit: unknown) => Result.isFailure(Doc.apply(doc, edit, checked))
    expect(refused({ words: "x", ops: [{ op: "move", from: "/blocks/1", path: "/blocks/2" }] })).toBe(true)
    expect(refused({ words: "x", ops: [{ op: "replace", path: "/title", value: "Mine" }] })).toBe(true)
    expect(
      refused({ words: "x", ops: Array.makeBy(21, () => ({ op: "add", path: "/blocks/-", value: note })) })
    ).toBe(true)
    expect(refused(add({ _tag: "text", id: "no text" }))).toBe(true)
    const diagram = { _tag: "diagram", id: "mine", diagram: { format: "mermaid", text: "flowchart LR\n  a --> b" } }
    expect(refused(add(diagram))).toBe(true)
    expect(Result.isSuccess(Doc.apply(doc, add(diagram), new Set([...checked, Doc.sourceKey(diagram as never)!]))))
      .toBe(true)
  })
})

describe("the offers, replayed from recorded signals", () => {
  const page: Offers.Page = {
    diagrams: ["chart"],
    codes: { code: "chart" },
    tours: [{ id: "home", title: "Take the tour" }]
  }

  it("offers a build after a diagram holds the view 3 s, and not before", () => {
    const inView = { _tag: "InView", block: "chart", at: 1000 } as const
    expect(Offers.decide([inView, { _tag: "Tick", at: 3900 }], page, Offers.fresh)).toBeUndefined()
    expect(Offers.decide([inView, { _tag: "Tick", at: 4000 }], page, Offers.fresh)?.rule).toBe("build")
    expect(
      Offers.decide(
        [inView, { _tag: "OutOfView", block: "chart", at: 2000 }, { _tag: "Tick", at: 5000 }],
        page,
        Offers.fresh
      )
    )
      .toBeUndefined()
  })

  it("offers a drawing for a selected code block and a tour for an empty search", () => {
    expect(Offers.decide([{ _tag: "Selected", block: "code", at: 10 }], page, Offers.fresh)).toMatchObject({
      rule: "draw-code",
      block: "chart"
    })
    expect(Offers.decide([{ _tag: "EmptySearch", at: 10 }], page, Offers.fresh)).toMatchObject({
      rule: "tour",
      tour: "home"
    })
  })

  it("offers once a page view, never a dismissed rule this session, nothing once stopped", () => {
    const signals: ReadonlyArray<Offers.Signal> = [{ _tag: "EmptySearch", at: 10 }]
    expect(Offers.decide(signals, page, { ...Offers.fresh, offered: true })).toBeUndefined()
    expect(Offers.decide(signals, page, { ...Offers.fresh, dismissed: ["tour"] })).toBeUndefined()
    expect(Offers.decide(signals, page, { ...Offers.fresh, stopped: true })).toBeUndefined()
    const store = new Map<string, string>([[Offers.keys.stopped, "1"], [Offers.keys.dismissed, "tour build"]])
    const storage = { getItem: (k: string) => store.get(k) ?? null } as Storage
    expect(Offers.remembered(storage, storage)).toEqual({ offered: false, dismissed: ["tour", "build"], stopped: true })
  })
})

describe("the line", () => {
  const env = Layer.mergeAll(Page.layerOf(page), Text.layerBuiltin)
  const facts: ReadonlyArray<Fact> = [
    { _tag: "Arrived", on: "chart#nodes/a", id: "a" },
    { _tag: "Said", text: "Hello.", id: "hello" },
    { _tag: "Arrived", on: "chart#nodes/b", by: "hop", id: "b" }
  ]
  const planned = (told: ReadonlyArray<Fact>) =>
    Script.plan(Script.make(Array.map(told, Script.after)), actors.full, start(view))
  const ms = (d: Duration.Duration): number => Duration.toMillis(d)
  const leaveOf = (moments: ReadonlyArray<Script.Moment>, id: string) =>
    Option.getOrThrow(Array.findFirst(moments, (m) => m.name === "leave" && m.id === id))
  const centre = (s: State) =>
    Shapes.centreOf(Option.getOrThrow(Array.findFirst(Shapes.marksOf(s), (m) => m.id === "ch-body")))

  layer(env)((it) => {
    it.effect("places facts one after another and gives their moments in order", () =>
      Effect.gen(function*() {
        const line = yield* planned(facts)
        const leaves = Array.filter(line.moments, (m) => m.name === "leave")
        expect(Array.map(leaves, (m) => m.fact)).toEqual([0, 1, 2])
        for (const [i, m] of leaves.entries()) {
          const before = Array.last(Array.filter(line.keys, (k) => k.fact === i - 1))
          expect(ms(m.time)).toBeGreaterThanOrEqual(
            Option.match(before, { onNone: () => 0, onSome: (k) => ms(k.time) })
          )
        }
        const times = Array.map(line.moments, (m) => ms(m.time))
        expect(times).toEqual(Array.sort(times, Number.Order))
        expect((yield* line.at(ms(leaveOf(line.moments, "hello").time) + 100)).words).toBe("Hello.")
        expect(line.problems).toEqual([])
      }))

    it.effect("grips a part from on top of it and lets go where its drop is placed, its grip each contact's point", () =>
      Effect.gen(function*() {
        const line = yield* planned([
          { _tag: "Arrived", on: "intro", id: "intro" },
          { _tag: "Held", part: "chart#nodes/a", id: "grip" },
          { _tag: "Dropped", part: "chart#nodes/a", into: "chart#nodes/b", id: "drop" }
        ])
        expect(line.problems).toEqual([])
        const [grip, drop] = line.contacts
        // nodes/a is (60, 220, 80 × 40): the body sits on its top edge, gripping just inside it.
        expect([grip?.fact._tag, grip?.with, grip?.point]).toEqual(["Held", "grip", { x: 100, y: 224 }])
        expect([drop?.fact._tag, drop?.with, drop?.point]).toEqual(["Dropped", "grip", { x: 320, y: 236 }])
        expect(centre(yield* line.at(ms(drop!.time)))).toEqual({ x: 320, y: 236 - 22 })
      }))

    it.effect("plays a fact told while others play where the film puts it, after the last of them", () =>
      Effect.scoped(Effect.gen(function*() {
        const nod: Fact = { _tag: "Reacted", kind: "nod", id: "nod" }
        const film = yield* planned([...facts, nod])
        const live = yield* Script.live(actors.full, start(view))
        const seen = yield* Ref.make<ReadonlyArray<Script.Moment>>([])
        yield* Effect.forkChild(Stream.runForEach(live.moments, (m) => Ref.update(seen, Array.append(m))))
        yield* Effect.yieldNow
        for (const f of facts) yield* Effect.forkChild(live.tell(f))
        yield* TestClock.adjust(100)
        const appended = yield* Effect.forkChild(live.tell(nod))
        yield* TestClock.adjust(ms(film.duration) + 200)
        yield* Fiber.join(appended)
        const mine = (moments: ReadonlyArray<Script.Moment>) =>
          Array.map(Array.filter(moments, (m) => m.id === "nod"), (m) => [m.name, m.frame])
        expect(mine(yield* Ref.get(seen))).toEqual(mine(film.moments))
        const last = Array.last(Array.filter(film.keys, (k) => k.fact === 2))
        expect(ms(leaveOf(yield* Ref.get(seen), "nod").time)).toBeGreaterThanOrEqual(
          Option.match(last, { onNone: () => Infinity, onSome: (k) => ms(k.time) })
        )
      })))

    it.effect("cuts into a moving fact from the state drawn, keeping its velocity: no jump, the fact taken back never lands", () =>
      Effect.scoped(Effect.gen(function*() {
        const there: Fact = { _tag: "Arrived", on: "chart#nodes/b", id: "there" }
        const elsewhere: Fact = { _tag: "Arrived", on: "intro", id: "elsewhere" }
        const film = yield* planned([there])
        const live = yield* Script.live(actors.full, start(view))
        const drawn = yield* Ref.make<ReadonlyArray<State>>([])
        const seen = yield* Ref.make<ReadonlyArray<Script.Moment>>([])
        yield* Effect.forkChild(Stream.runForEach(live.frames, (s) => Ref.update(drawn, Array.append(s))))
        yield* Effect.forkChild(Stream.runForEach(live.moments, (m) => Ref.update(seen, Array.append(m))))
        yield* Effect.yieldNow
        const going = yield* Effect.forkChild(live.tell(there))
        const arrive = Option.getOrThrow(Array.findFirst(film.moments, (m) => m.name === "arrive"))
        const mid = 0.4 * ms(arrive.time)
        yield* TestClock.adjust(mid)
        const before = yield* Ref.get(drawn)
        const a = centre(before.at(-2)!)
        const b = centre(before.at(-1)!)
        expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThan(0)
        yield* Fiber.interrupt(going)
        const landed = yield* Effect.forkChild(live.tell(elsewhere))
        yield* TestClock.adjust(4000)
        expect((yield* Fiber.join(landed)).id).toBe("elsewhere")
        // The cut is planned from the next frame, `k`: up to it, every mark is drawn within 4 px of where the line it cut
        // would draw it (no jump), and from it the body keeps the speed it had (its step changes by under 4 px).
        const k = before.length
        const all = yield* Ref.get(drawn)
        for (const i of [k - 1, k]) {
          const cut = Shapes.marksOf(all[i]!)
          const kept = Shapes.marksOf(yield* film.at((i * 1000) / 60))
          expect(Array.map(cut, (m) => m.id)).toEqual(Array.map(kept, (m) => m.id))
          for (const [j, m] of cut.entries()) {
            const p = Shapes.centreOf(m)
            const q = Shapes.centreOf(kept[j]!)
            expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(4)
          }
        }
        const p = centre(all[k - 1]!)
        const q = centre(all[k]!)
        const r = centre(all[k + 1]!)
        expect(Math.hypot(r.x - q.x - (q.x - p.x), r.y - q.y - (q.y - p.y))).toBeLessThan(4)
        const moments = yield* Ref.get(seen)
        expect(leaveOf(moments, "elsewhere").frame).toBeLessThanOrEqual(k)
        expect(Array.some(moments, (m) => m.id === "there" && m.name === "arrive")).toBe(false)
      })))

    it.effect(
      "keeps the library's laws, in full motion and reduced: mix, move, seek, frames and keys",
      () =>
        Effect.gen(function*() {
          const part = Schema.Literals(["intro", "chart", "chart#nodes/a", "chart#nodes/b"])
          const facts = Schema.Union([
            Schema.Struct({
              _tag: Schema.tag("Arrived"),
              on: part,
              by: Schema.optionalKey(Schema.Literals(["roll", "hop", "zip"]))
            }),
            Schema.Struct({
              _tag: Schema.tag("Posed"),
              name: Schema.Literals([...moods, "look"]),
              toward: Schema.optionalKey(part)
            }),
            Schema.Struct({ _tag: Schema.tag("Pressed"), part }),
            Schema.Struct({ _tag: Schema.tag("Held"), part }),
            Schema.Struct({
              _tag: Schema.tag("Dropped"),
              part: Schema.Literal("chart#nodes/a"),
              into: Schema.Literal("chart#nodes/b")
            }),
            Schema.Struct({ _tag: Schema.tag("Hovered"), part }),
            Schema.Struct({ _tag: Schema.tag("Traced"), part }),
            Schema.Struct({ _tag: Schema.tag("Became"), part }),
            Schema.Struct({
              _tag: Schema.tag("Split"),
              parts: Schema.Array(part).check(Schema.isMinLength(1), Schema.isMaxLength(3))
            }),
            Schema.Struct({ _tag: Schema.tag("Merged"), on: Schema.optionalKey(part) }),
            Schema.Struct({ _tag: Schema.tag("Said"), text: Schema.Literals(["Hello.", "A longer line of words."]) }),
            Schema.Struct({ _tag: Schema.tag("Waited"), ms: Schema.Literals([0, 300]) }),
            Schema.Struct({ _tag: Schema.tag("Reacted"), kind: Schema.Literals(["cheer", "shrug", "nod", "bonk"]) }),
            Schema.Struct({
              _tag: Schema.tag("Drew"),
              block: Schema.Literal("chart"),
              parts: Schema.Tuple([Schema.Literal("chart#nodes/a"), Schema.Literal("chart#nodes/b")]),
              budget: Schema.Literal(2000)
            }),
            Schema.Struct({ _tag: Schema.tag("Edited"), edit: Schema.Literal("e1") })
          ])
          // The states drawn from the State Schema, each number held to the page's scale (a finite number near the
          // largest overflows any blend), as a page gives them.
          const onPage = (v: unknown): unknown =>
            typeof v === "number"
              ? Number.clamp(v, { minimum: -3000, maximum: 3000 })
              : Array.isArray(v)
              ? Array.map(v, onPage)
              : typeof v === "object" && v !== null
              ? Record.map(v as Readonly<Record<string, unknown>>, onPage)
              : v
          const states = Arbitrary.schema(State).pipe(Arbitrary.map((s) => onPage(s) as State))
          for (const actor of [actors.full, actors.reduced]) {
            const results = yield* ScriptTesting.laws(actor, {
              runs: 25,
              seed: 7,
              facts: Arbitrary.schema(facts),
              states
            })
            expect(Array.filter(results, (r) => !r.ok)).toEqual([])
            expect(Array.map(results, (r) => r.law)).toEqual(["mix", "move", "seek", "frames", "keys"])
          }
        }),
      { timeout: 120_000 }
    )

    it.effect("moves through r10's states, speaking from the moment a fact of words leaves", () =>
      Effect.gen(function*() {
        const run = (signals: ReadonlyArray<Signal>) => Array.reduce(signals, "resting" as Mode, next)
        expect(run([{ _tag: "Offered" }])).toBe("offering")
        expect(run([{ _tag: "Offered" }, { _tag: "Dismissed" }])).toBe("resting")
        expect(run([{ _tag: "Typed" }])).toBe("listening")
        expect(run([{ _tag: "Typed" }, { _tag: "Sent" }])).toBe("resting")
        expect(run([{ _tag: "RunStarted" }])).toBe("thinking")
        expect(run([{ _tag: "StepStarted", kind: "say" }])).toBe("speaking")
        expect(run([{ _tag: "StepStarted", kind: "react" }])).toBe("reacting")
        expect(run([{ _tag: "StepStarted", kind: "go" }, { _tag: "Finished" }])).toBe("resting")
        expect(run([{ _tag: "TurnedOff" }, { _tag: "Offered" }])).toBe("off")
        expect(run([{ _tag: "TurnedOff" }, { _tag: "TurnedOn" }])).toBe("resting")
        const line = yield* planned(facts)
        const said = facts[leaveOf(line.moments, "hello").fact]!
        expect(run([{ _tag: "RunStarted" }, { _tag: "StepStarted", kind: Tour.kindOf(said) }])).toBe("speaking")
      }))
  })
})

describe("the catalog rows", () => {
  layer(BunServices.layer)((it) => {
    it.effect("are the six step 14 draws and its board (DESIGN-3 §10): character-live-edit stays planned", () =>
      Effect.gen(function*() {
        expect(Array.filter(yield* exampleFiles, String.startsWith("character-"))).toEqual([
          "character-draws-diagram.ts",
          "character-morph-split-merge.ts",
          "character-on-the-page.ts",
          "character-points-at-part.ts",
          "character-posed-on-a-board.ts",
          "character-reduced-motion.ts",
          "character-tour.ts"
        ])
      }))
  })
})

describe("the character's asks of a board, between two bundles", () => {
  const reply = () => undefined
  const event = (detail: unknown) => new CustomEvent(DROP, { detail })
  it("a board answers an ask of the shape it expects, and nothing else", () => {
    const drop = { part: "cards/docs", into: "columns/done", at: { x: 1, y: 2 }, reply }
    expect(askOf(event(drop), isDropAsk)).toBe(drop)
    expect(askOf(event({ part: "cards/docs", into: "columns/done", reply }), isLandedAsk)).toBeDefined()
    expect(askOf(event({ reply }), isModelAsk)).toBeDefined()
    // A point missing, a reply that is no function, no detail, or a plain event: the board leaves it unanswered.
    expect(askOf(event({ ...drop, at: { x: 1 } }), isDropAsk)).toBeUndefined()
    expect(askOf(event({ ...drop, reply: "later" }), isDropAsk)).toBeUndefined()
    expect(askOf(event(null), isModelAsk)).toBeUndefined()
    expect(askOf(new Event(DROP), isModelAsk)).toBeUndefined()
  })
})
