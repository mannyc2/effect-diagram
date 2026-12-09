/**
 * The character's parts, each alone (step 14): the rig and its blends, the shapes, the script's checks with their
 * problems, the page edit's policy and undo, the offers replayed from recorded signals, and the performer's queue,
 * interruptions, events and states; and its catalog rows.
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { guide as gettingStarted } from "../guides/getting-started.ts"
import * as Doc from "../src/character/Document.ts"
import * as Offers from "../src/character/Offers.ts"
import * as Performer from "../src/character/Performer.ts"
import { blend, blinkLayer, isRig, moodLayer, moods, REST, talkLayer } from "../src/character/Rig.ts"
import * as Script from "../src/character/Script.ts"
import * as Shapes from "../src/character/Shapes.ts"
import { boxOutline, fixed, type Target } from "../src/character/Stage.ts"
import * as Verbs from "../src/character/Verbs.ts"
import { exampleFiles, read } from "../src/files.ts"

const box = (anchor: string, x: number, y: number, width: number, height: number): Target => {
  const b = { x, y, width, height }
  return { anchor, box: b, outline: boxOutline(b), line: false }
}
const view = { x: 0, y: 0, width: 1280, height: 800 }
const stage = fixed(
  [
    box("intro", 40, 120, 720, 44),
    box("chart", 40, 200, 400, 200),
    box("chart#nodes/a", 60, 220, 80, 40),
    box("chart#nodes/b", 300, 220, 80, 40)
  ],
  { chart: ["nodes/a", "nodes/b"] },
  { width: 1280, height: 1200, view, home: { x: 1224, y: 736 } }
)
const known: Script.Known = {
  anchors: ["intro", "chart", "chart#nodes/a", "chart#nodes/b", "ui:dock"],
  blocks: ["chart"],
  edits: ["e1"]
}

describe("the rig", () => {
  it("blends layers by weight, and every blend is a rig", () => {
    expect(isRig(REST)).toBe(true)
    for (const mood of moods) {
      for (const w of [0, 0.3, 1]) {
        expect(isRig(blend(REST, [moodLayer(mood, w), blinkLayer(130), talkLayer(400, 900)]))).toBe(true)
      }
    }
    expect(blend(REST, [moodLayer("happy", 0)])).toEqual(blend(REST, []))
    const half = blend(REST, [{ pose: { squash: 0.5 }, weight: 0.5 }])
    expect(half.squash).toBeCloseTo(REST.squash + (0.5 - REST.squash) / 2)
    expect(blend(REST, [{ pose: { squash: 9 }, weight: 1 }]).squash).toBe(1)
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
    const [ink, pencil] = [Shapes.stillSvg(ms, "ink", 120, 120), Shapes.stillSvg(ms, "pencil", 120, 120)]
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
    expect(Result.isSuccess(Script.check(good, known))).toBe(true)
  })

  it("names where a script does not decode", () => {
    const r = Script.check({ steps: [{ _tag: "go", to: "chart" }, { _tag: "wave" }] }, known)
    expect(Result.isFailure(r) && Array.every(r.failure, (p) => p.code === "does-not-decode")).toBe(true)
    expect(Result.isFailure(r) && Array.some(r.failure, (p) => String.startsWith(p.path, "/steps/1"))).toBe(true)
  })

  it("names an unknown anchor with the closest as its fix, all or nothing", () => {
    const r = Script.check({ steps: [...good.steps, { _tag: "point", at: "chart#nodes/c" }] }, known)
    expect(Result.isFailure(r) ? r.failure : []).toEqual([{
      code: "unknown-anchor",
      path: "/steps/3/at",
      fix: "closest: chart#nodes/a"
    }])
  })

  it("names an unknown edit or block, a script past 30 s, and an edit on the scroll clock", () => {
    const codes = (input: unknown, tour = false) => {
      const r = tour ? Script.checkTour(input, known) : Script.check(input, known)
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

describe("the performer", () => {
  const steps: ReadonlyArray<Script.Step> = [
    { _tag: "go", to: "chart#nodes/a" },
    { _tag: "say", text: "Hello." },
    { _tag: "go", to: "chart#nodes/b", by: "hop" }
  ]
  const perf = Performer.compile(steps, Verbs.start(stage), stage)

  it("places steps one after another and reports their events in order", () => {
    expect(Array.map(perf.steps, (p) => p.start)).toEqual([
      0,
      perf.steps[0]!.played.duration,
      perf.steps[0]!.played.duration + perf.steps[1]!.played.duration
    ])
    const events = Performer.events(perf, -1, perf.duration)
    expect(Array.map(Array.filter(events, (e) => e._tag === "Started"), (e) => e.step)).toEqual([0, 1, 2])
    const times = Array.map(events, (e) => e.time)
    expect(times).toEqual(Array.sort(times, Number.Order))
    expect(Performer.sayingAt(perf, perf.steps[1]!.start + 10)).toBe("Hello.")
  })

  it("appends after the last step and cuts into a moving step keeping its velocity", () => {
    const grown = Performer.append(perf, [{ _tag: "react", kind: "nod" }], stage)
    expect(grown.steps.at(-1)?.start).toBe(perf.duration)
    const mid = perf.steps[0]!.start + perf.steps[0]!.played.arrive * 0.4
    const moving = Performer.stateAt(perf, mid)
    expect(Math.hypot(moving.vx, moving.vy)).toBeGreaterThan(0)
    const cut = Performer.interrupt(perf, mid, [{ _tag: "go", to: "intro" }], stage)
    expect(cut.steps[0]?.cut).toBeCloseTo(mid)
    expect(
      Array.some(Performer.events(cut, mid - 1, cut.duration), (e) => e._tag === "Finished" && e.interrupted === true)
    )
      .toBe(true)
    const first = cut.steps.at(-1)!
    const [a, b] = [Performer.marksAt(cut, first.start + 1), Performer.marksAt(perf, mid)]
    const at = (ms: ReadonlyArray<Shapes.Mark>) =>
      Shapes.centreOf(Option.getOrThrow(Array.findFirst(ms, (m) => m.id === "ch-body")))
    expect(Math.hypot(at(a).x - at(b).x, at(a).y - at(b).y)).toBeLessThan(4)
  })

  it("moves through r10's states", () => {
    const run = (signals: ReadonlyArray<Performer.Signal>) =>
      Array.reduce(signals, "resting" as Performer.Mode, Performer.next)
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
    expect(Performer.modeAt(perf, perf.steps[1]!.start + 1)).toBe("speaking")
  })
})

describe("the catalog rows", () => {
  layer(BunServices.layer)((it) => {
    it.effect("are the six step 14 draws: character-live-edit stays planned and character-recast is out", () =>
      Effect.gen(function*() {
        expect(Array.filter(yield* exampleFiles, String.startsWith("character-"))).toEqual([
          "character-draws-diagram.ts",
          "character-morph-split-merge.ts",
          "character-on-the-page.ts",
          "character-points-at-part.ts",
          "character-reduced-motion.ts",
          "character-tour.ts"
        ])
      }))
  })
})
