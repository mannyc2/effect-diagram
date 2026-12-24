/**
 * The scene package, observed: a look's paint tells which rule gave each mark each field and each rule's tally; a
 * visual's preparation tells its stage-1 cache's answers, its relations' rounds and the boxes it placed; the scene's
 * checks (`overlaps`, `lint`, `legible`) each tell what they checked in one wide event. With no sink, every one gives
 * the same result.
 */
import { describe, expect, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Observe from "effect-diagram/Observe"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as FlowModel } from "effect-diagram/types/flowchart"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import { isText } from "./tags.ts"

/** The library's events this file tells apart. */
const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
const isCacheOp = /*#__PURE__*/ eventIs("CacheOp")
const isEngineRound = /*#__PURE__*/ eventIs("EngineRound")
const isMatchStat = /*#__PURE__*/ eventIs("MatchStat")
const isPassSnapshot = /*#__PURE__*/ eventIs("PassSnapshot")
const isRuleEval = /*#__PURE__*/ eventIs("RuleEval")
const isWideEvent = /*#__PURE__*/ eventIs("WideEvent")

/** A recorder that keeps every category. */
const recorder = Observe.make({ mask: Observe.ALL, capacity: 100_000 })

/** The events a recorder kept. */
const eventsOf = (kept: Observe.FlightRecorder) => Array.map(kept.snapshot(), (e) => e.event)

/** The marks of a scene that `keep` holds for. */
const marksWhere = (scene: Scene.Scene, keep: (m: Scene.Mark) => boolean) => Array.filter(scene.marks, keep).length

/** A small flowchart: a step that branches, one branch going on. */
const model: FlowModel = {
  title: "Branching",
  nodes: Array.makeBy(4, (i) => ({ id: `n${i}`, label: `Step ${i}` })),
  edges: [{ from: "n0", to: "n1" }, { from: "n0", to: "n2" }, { from: "n1", to: "n3" }]
}

/** The flowchart drawn as `Diagram.draw` draws it. */
const flowchart = Effect.map(Diagram.draw(Flowchart, model), (drawn) => drawn.scene)

/** Its lists keyed as a page with no catalog keys them: nodes by id, edges by their ends. */
const keyings = [{ key: "nodes", id: "id" }, { key: "edges", id: "id", ends: ["from", "to"] as const }]

/** Four rules: every node, all of `n1` (more telling, so it comes last), every edge, and the title. */
const look = Look.merge(Look.standard, {
  rules: [
    { when: { role: "node" }, set: { fill: "accent" } },
    { when: { ids: ["n1"] }, set: { fill: "danger", stroke: "accent" } },
    { when: { role: "edge" }, set: { stroke: "muted", head: "none" } },
    { when: { role: "title" }, set: { color: "accent" } }
  ]
})

layer(Testing.TestTextMetrics.layer())("Look.paint, observed", (it) => {
  it.effect("tells each rule's matched, missed and overridden marks, and the rule each mark kept each field from", () =>
    Effect.gen(function*() {
      const scene = yield* flowchart
      const styles = Look.stylesOf(look, "flowchart", keyings, model)
      const kept = yield* recorder
      const painted = Look.paint(scene, styles, look, [], kept)
      expect(painted).toEqual(Look.paint(scene, styles, look, []))
      const events = eventsOf(kept)
      const stats = Array.filter(events, isMatchStat)
      const all = scene.marks.length
      const nodes = marksWhere(scene, (m) => m.role === "node")
      const n1 = marksWhere(scene, (m) => m.part === "nodes/n1")
      const edges = marksWhere(scene, (m) => m.role === "edge")
      const titles = marksWhere(scene, (m) => m.role === "title")
      expect([nodes, n1, edges]).toEqual([expect.any(Number), expect.any(Number), expect.any(Number)])
      expect(nodes * n1 * edges).toBeGreaterThan(0)
      // In the cascade's order, least telling first: `n1`'s rule names ids, so it comes after the three of one role.
      const stat = { _tag: "MatchStat", subsystem: "look" } as const
      expect(stats).toEqual([
        // Every node's fill, but `n1`'s node, which the ids rule fills.
        { ...stat, rule: "/rules/0", matched: nodes, missed: all - nodes, overridden: 1 },
        { ...stat, rule: "/rules/2", matched: edges, missed: all - edges, overridden: 0 },
        { ...stat, rule: "/rules/3", matched: titles, missed: all - titles, overridden: 0 },
        { ...stat, rule: "/rules/1", matched: n1, missed: all - n1, overridden: 0 }
      ])
      // One say a field a rule sets, on each mark it picks.
      const evals = Array.filter(events, isRuleEval)
      expect(evals.length).toBe(nodes + 2 * n1 + 2 * edges + titles)
      const on = (target: string) => Array.filter(evals, (e) => e.target === target)
      expect(on("nodes/n1")).toEqual([
        {
          _tag: "RuleEval",
          rule: "/rules/0",
          target: "nodes/n1",
          property: "fill",
          outcome: "overridden",
          by: "/rules/1"
        },
        { _tag: "RuleEval", rule: "/rules/1", target: "nodes/n1", property: "fill", outcome: "applied" },
        { _tag: "RuleEval", rule: "/rules/1", target: "nodes/n1", property: "stroke", outcome: "applied" }
      ])
      // A line end is a shaping field: drawn by the type, or unhonored by one that does not draw it.
      const edge = Array.findFirst(scene.marks, (m) => m.role === "edge")
      const id = Option.match(edge, { onNone: () => "", onSome: (m) => m.id })
      expect(Array.map(on(id), (e) => [e.rule, e.property, e.outcome])).toEqual([
        ["/rules/2", "stroke", "applied"],
        ["/rules/2", "head", "unhonored"]
      ])
      const drawn = yield* recorder
      Look.paint(scene, styles, look, ["head"], drawn)
      const heads = Array.filter(eventsOf(drawn), (e) => isRuleEval(e) && e.property === "head")
      expect(heads.length).toBe(edges)
      expect(Array.every(heads, (e) => isRuleEval(e) && e.outcome === "applied")).toBe(true)
    }))

  it.effect("says the cascade's say on a mark a rule hides: hidden, by that rule, beside the rest, though it is gone", () =>
    Effect.gen(function*() {
      const scene = yield* flowchart
      const hiding = Look.merge(Look.standard, {
        rules: [{ when: { role: "node" }, set: { fill: "accent" } }, { when: { ids: ["n3"] }, set: { hidden: true } }]
      })
      const kept = yield* recorder
      const painted = Look.paint(scene, Look.stylesOf(hiding, "flowchart", keyings, model), hiding, [], kept)
      expect(Array.some(scene.marks, (m) => m.id === "nodes/n3")).toBe(true)
      expect(Array.some(painted.marks, (m) => m.part === "nodes/n3")).toBe(false)
      const says = Array.flatMap(
        eventsOf(kept),
        (e) => isRuleEval(e) && e.target === "nodes/n3" ? [[e.rule, e.property, e.outcome]] : []
      )
      expect(says).toEqual([["/rules/0", "fill", "applied"], ["/rules/1", "hidden", "applied"]])
    }))

  it.effect("with no sink, or one that takes no match, the paint is the same and nothing is told", () =>
    Effect.gen(function*() {
      const scene = yield* flowchart
      const styles = Look.stylesOf(look, "flowchart", keyings, model)
      const wide = yield* Observe.make({ mask: Observe.WIDE | Observe.PASS })
      expect(Look.paint(scene, styles, look, [], wide)).toEqual(Look.paint(scene, styles, look, []))
      expect(wide.written).toBe(0)
    }))
})

const measure = Text.measureBuiltin

/** Words in a row, each its own text, with its word for its id. */
const words = (ws: ReadonlyArray<string>) =>
  Visual.row(Array.map(ws, (w) => Visual.text(w).pipe(Visual.withId(w))), { gap: 8 })

/**
 * Whether `target` can be reached from `root` by its fields, a map's keys and values and a set's members: what keeping
 * `root` keeps alive (a function's closure aside, which no walk can enter).
 */
const reaches = (root: unknown, target: unknown): boolean => {
  const seen = new Set<object>()
  const todo: Array<unknown> = [root]
  for (let u = todo.pop(); u !== undefined || todo.length > 0; u = todo.pop()) {
    if (u === target) return true
    if (!Predicate.isObject(u) || seen.has(u) || ArrayBuffer.isView(u)) continue
    seen.add(u)
    if (u instanceof Map) { for (const [k, v] of u) todo.push(k, v) }
    else if (u instanceof Set) { for (const v of u) todo.push(v) }
    else for (const key of Reflect.ownKeys(u)) todo.push(Reflect.get(u, key))
  }
  return false
}

/** An align across subtrees in a centred column, which centres again what the align moves: it settles in rounds. */
const centred = () => {
  const c = Visual.ref("c")
  const d = Visual.ref("d")
  return Visual.column([
    Visual.canvas([Visual.rect({ width: 30, height: 10 }).pipe(Visual.bind(c))]),
    Visual.canvas([Visual.rect({ width: 20, height: 10 }), Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(d))])
  ], { align: "center" }).pipe(Visual.withRelations([Visual.align("left", [d, c])]))
}

describe("Visual's preparation, observed", () => {
  layer(Testing.TestTextMetrics.layer())((it) => {
    it.effect("the stage-1 cache: misses and stores, then hits and clones over the previous one, dropped for a new look", () =>
      Effect.gen(function*() {
        const one = yield* recorder
        const first = yield* Effect.provideService(
          Visual.prepare(words(["alpha", "beta"]), { measure }),
          Observe.Current,
          one
        )
        const ops = (kept: Observe.FlightRecorder) =>
          Array.flatMap(eventsOf(kept), (e) => (isCacheOp(e) ? [[e.op, e.key ?? ""]] : []))
        expect(ops(one)).toEqual([["miss", "alpha"], ["store", "alpha"], ["miss", "beta"], ["store", "beta"]])
        const two = yield* recorder
        const next = words(["alpha", "beta", "gamma"])
        const second = yield* Effect.provideService(
          Visual.prepare(next, { measure, previous: first }),
          Observe.Current,
          two
        )
        // Each word kept from the last preparation is handed out and copied into this one's; the new one is laid out.
        expect(ops(two)).toEqual([
          ["hit", "alpha"],
          ["clone", "alpha"],
          ["hit", "beta"],
          ["clone", "beta"],
          ["miss", "gamma"],
          ["store", "gamma"]
        ])
        const sizes = Array.flatMap(eventsOf(two), (e) => (isCacheOp(e) ? [e.size] : []))
        expect(Array.every(Array.filter(sizes, (s) => s !== undefined), (s) => s >= 1)).toBe(true)
        // The same preparation, unobserved.
        const plain = yield* Visual.prepare(next, { measure, previous: first })
        expect(second.scene).toEqual(plain.scene)
        // Under another look the previous cache is dropped whole: its three entries.
        const three = yield* recorder
        const other = Look.merge(Look.standard, { name: "other" })
        yield* Effect.provideService(
          Visual.prepare(next, { measure, previous: second, look: other }),
          Observe.Current,
          three
        )
        expect(Array.take(eventsOf(three), 1)).toEqual([
          { _tag: "CacheOp", cache: "visual/stage1", op: "invalidate", size: 3 }
        ])
      }))

    it.effect("the relations' rounds, each with its residual and the nodes it moved, down to one that moves nothing", () =>
      Effect.gen(function*() {
        const kept = yield* recorder
        const scene = yield* Effect.provideService(Visual.compile(centred(), { measure }), Observe.Current, kept)
        expect(scene).toEqual(yield* Visual.compile(centred(), { measure }))
        const rounds = Array.filter(eventsOf(kept), isEngineRound)
        expect(rounds.length).toBeGreaterThanOrEqual(2)
        expect(Array.map(rounds, (r) => [r.engine, r.phase, r.round])).toEqual(
          Array.makeBy(rounds.length, (i) => ["visual/relations", "settle", i + 1])
        )
        const first = rounds[0]
        const last = rounds[rounds.length - 1]
        expect(first?.value).toBeGreaterThan(0)
        expect(first?.moved).toBeGreaterThanOrEqual(1)
        expect(last?.value).toBeLessThan(1e-6)
        expect(last?.moved).toBe(0)
      }))

    it.effect("one snapshot of the boxes placed: each mark's id, its part and its box as drawn", () =>
      Effect.gen(function*() {
        const kept = yield* recorder
        const prepared = yield* Effect.provideService(Visual.prepare(centred(), { measure }), Observe.Current, kept)
        const snaps = Array.filter(eventsOf(kept), isPassSnapshot)
        expect(Array.map(snaps, (s) => [s.stage, s.pass])).toEqual([["visual/prepare", 0]])
        const boxes = snaps[0]?.boxes ?? []
        expect(Array.map(boxes, (b) => b.id)).toEqual(Array.map(prepared.scene.marks, (m) => m.id))
        Array.forEach(prepared.scene.marks, (m, i) => {
          const b = Scene.bounds([m])
          expect(boxes[i]).toMatchObject({ x: b.x, y: b.y, w: b.width, h: b.height })
        })
      }))

    it.effect("a preparation kept holds neither the sink it told nor the last preparation's cache", () =>
      Effect.gen(function*() {
        const kept = yield* recorder
        const first = yield* Effect.provideService(
          Visual.prepare(words(["alpha", "beta"]), { measure }),
          Observe.Current,
          kept
        )
        expect(reaches(first, kept)).toBe(false)
        // What the next reuses of the last it copies into its own cache: the last one's it does not hold.
        const last = Reflect.get(first, "cache")
        const second = yield* Effect.provideService(
          Visual.prepare(words(["alpha", "beta", "gamma"]), { measure, previous: first }),
          Observe.Current,
          kept
        )
        expect(Array.filter(eventsOf(kept), (e) => isCacheOp(e) && e.op === "hit")).toHaveLength(2)
        expect(reaches(second, kept)).toBe(false)
        expect(Predicate.isObject(last) && reaches(second, Reflect.get(last, "next"))).toBe(false)
      }))

    it.effect("a solve that is an Effect is waited for in the one pass: the last cache dropped once, the boxes said once", () =>
      Effect.gen(function*() {
        const beside = Visual.customLayout({
          key: "beside",
          version: 1,
          children: [
            { id: "a", visual: Visual.rect({ width: 30, height: 10 }) },
            { id: "b", visual: Visual.rect({ width: 20, height: 10 }) }
          ],
          solve: () =>
            Effect.succeed({
              size: { width: 60, height: 10 },
              positions: new Map([["a", { x: 0, y: 0 }], ["b", { x: 40, y: 0 }]])
            })
        })
        const first = yield* Visual.prepare(beside)
        const kept = yield* recorder
        const other = Look.merge(Look.standard, { name: "other" })
        const again = yield* Visual.prepare(beside, { previous: first, look: other }).pipe(Observe.withSink(kept))
        expect(again.scene).toEqual((yield* Visual.prepare(beside, { previous: first, look: other })).scene)
        // The visual is walked once: the cache made under the last look is dropped once, and each child laid out once.
        const events = eventsOf(kept)
        const ops = Array.flatMap(events, (e) => (isCacheOp(e) ? [e.op] : []))
        expect(Array.filter(ops, (op) => op === "invalidate")).toHaveLength(1)
        const snaps = Array.flatMap(events, (e) => (isPassSnapshot(e) ? [[e.stage, e.pass]] : []))
        expect(snaps).toEqual([["visual/prepare", 0]])
      }))

    it.effect("Visual.prepare reads the sink in effect, and files what it tells under its span", () =>
      Effect.gen(function*() {
        const kept = yield* recorder
        const prepared = yield* Visual.prepare(centred()).pipe(Observe.withSink(kept))
        const plain = yield* Visual.prepare(centred())
        expect(prepared.scene).toEqual(plain.scene)
        const entries = kept.snapshot()
        const tags = Array.dedupe(Array.map(entries, (e) => e.event._tag))
        expect(tags).toEqual(expect.arrayContaining(["CacheOp", "EngineRound", "PassSnapshot"]))
        expect(Array.every(entries, (e) => e.span !== undefined && e.span === entries[0]?.span)).toBe(true)
      }))
  })
})

/** A text mark at a place, 40 px wide. */
const word = (id: string, x: number, y: number): Scene.Mark => ({
  _tag: "Text",
  id,
  role: "label",
  x,
  y,
  lines: ["Hello"],
  widths: [40],
  font: { family: "Geist", size: 14 },
  anchor: "start"
})

/** The wide events a recorder kept. */
const wideOf = (kept: Observe.FlightRecorder) => Array.filter(eventsOf(kept), isWideEvent)

layer(Testing.TestTextMetrics.layer())("Scene's checks, observed", (it) => {
  it.effect("overlaps: the marks and texts checked, the pairs looked at, and the overlaps found by code", () =>
    Effect.gen(function*() {
      const scene = yield* flowchart
      const kept = yield* recorder
      const found = Scene.overlaps(scene, kept)
      expect(found).toEqual(Scene.overlaps(scene))
      // Each text is checked against the marks before it whose boxes meet its own.
      const boxes = Array.map(scene.marks, (m) => Scene.boundsOf({ ...scene, marks: [m] }))
      const meets = (a: Scene.Box, b: Scene.Box) =>
        a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
      const pairs = Array.reduce(
        scene.marks,
        0,
        (n, m, i) => (isText(m) ? n + Array.countBy(Array.take(boxes, i), (b) => meets(b, boxes[i] ?? b)) : n)
      )
      expect(pairs).toBeGreaterThan(0)
      expect(wideOf(kept)).toEqual([{
        _tag: "WideEvent",
        unit: "scene/overlaps",
        ms: 0,
        ok: found.length === 0,
        fields: {
          marks: scene.marks.length,
          texts: marksWhere(scene, isText),
          pairs,
          findings: found.length
        }
      }])
      const both = Scene.overlay(Scene.empty(200, 100), [word("t1", 10, 20), word("t2", 10, 20)])
      const twice = yield* recorder
      expect(Array.map(Scene.overlaps(both, twice), (p) => p.code)).toEqual(["overlap"])
      expect(wideOf(twice)).toEqual([{
        _tag: "WideEvent",
        unit: "scene/overlaps",
        ms: 0,
        ok: false,
        fields: { marks: 2, texts: 2, pairs: 1, findings: 1, "code.overlap": 1 }
      }])
    }))

  it.effect("lint: one event with the marks, texts and groups checked and the problems by code", () =>
    Effect.gen(function*() {
      const both = Scene.overlay(Scene.empty(200, 100), [word("t1", 10, 20), word("t1", 10, 20)])
      const kept = yield* recorder
      const problems = Scene.lint(both, { sink: kept })
      expect(problems).toEqual(Scene.lint(both))
      const codes: { [code: string]: number } = {}
      for (const p of problems) codes[`code.${p.code}`] = (codes[`code.${p.code}`] ?? 0) + 1
      expect(codes["code.duplicate-id"]).toBe(1)
      expect(wideOf(kept)).toEqual([{
        _tag: "WideEvent",
        unit: "scene/lint",
        ms: 0,
        ok: false,
        fields: { marks: 2, texts: 2, groups: 0, findings: problems.length, ...codes }
      }])
    }))

  it.effect("legible: the marks checked, those repainted and the colours added, and what reads on none", () =>
    Effect.gen(function*() {
      const drawn = yield* flowchart
      // `n1` filled navy by its author: its label, in the look's dark text, would not read on it.
      const marks = Array.map(
        drawn.marks,
        (m) => m.id === "nodes/n1" && m.role === "node" ? { ...m, paint: { ...m.paint, fill: "#000080" } } : m
      )
      const scene = { ...drawn, marks }
      const kept = yield* recorder
      const [out, problems] = Scene.legible(scene, Look.standard, kept)
      expect([out, problems]).toEqual(Scene.legible(scene, Look.standard))
      const repainted = Array.filter(out.marks, (m, i) => m !== scene.marks[i])
      expect(Array.map(repainted, (m) => m.id)).toEqual(["nodes/n1#label"])
      expect(wideOf(kept)).toEqual([{
        _tag: "WideEvent",
        unit: "scene/legible",
        ms: 0,
        ok: problems.length === 0,
        fields: {
          marks: scene.marks.length,
          repainted: 1,
          swatches: Record.size(out.palette) - Record.size(scene.palette),
          findings: problems.length
        }
      }])
      expect(Record.size(out.palette)).toBeGreaterThan(Record.size(scene.palette))
    }))

  it.effect("with no sink, or one that takes no wide events, the checks give the same and tell nothing", () =>
    Effect.gen(function*() {
      const scene = yield* flowchart
      const narrow = yield* Observe.make({ mask: Observe.MATCH | Observe.CACHE })
      expect(Scene.overlaps(scene, narrow)).toEqual(Scene.overlaps(scene))
      expect(Scene.lint(scene, { sink: narrow })).toEqual(Scene.lint(scene))
      expect(Scene.legible(scene, Look.standard, narrow)).toEqual(Scene.legible(scene, Look.standard))
      expect(narrow.written).toBe(0)
    }))

  it.effect("overlaps: part-bearing findings carry bounded finding.<i>.{code,at,msg} for workbench pins", () =>
    Effect.gen(function*() {
      const m1 = { ...word("t1", 10, 20), part: "nodes/a" }
      const m2 = { ...word("t2", 10, 20), part: "nodes/b" }
      const kept = yield* recorder
      const found = Scene.overlaps(Scene.overlay(Scene.empty(200, 100), [m1, m2]), kept)
      expect(found).toHaveLength(1)
      expect(wideOf(kept)).toEqual([{
        _tag: "WideEvent",
        unit: "scene/overlaps",
        ms: 0,
        ok: false,
        fields: {
          marks: 2,
          texts: 2,
          pairs: 1,
          findings: 1,
          "code.overlap": 1,
          "finding.0.code": "overlap",
          "finding.0.at": "/nodes/b",
          "finding.0.msg": "t2 overlaps the text t1"
        }
      }])
    }))
})
