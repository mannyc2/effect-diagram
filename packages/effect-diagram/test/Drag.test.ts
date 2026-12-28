/**
 * The drag engine on diagrams (`Drag.start` over `DragTarget.make`), each behaviour through the public API: the
 * renders behind the pointer nearest first; a drop that stops them; the public combinators on Kanban (`dropTarget`,
 * `whenFar`, `withSnapRadius`, `switchToStateAndFollow`, `withChaining`, `during`, `withBranchTransition`) and how
 * `during` and `onDrop` compose; the transitions a nested spec asks for; the key a held line is drawn under once a
 * `source` end moves; a grab on a transformed line, and a pointer sample that is no point; and a render that fails,
 * which refuses its state once rather than being run again for ever.
 */
import { expect, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as Model } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import { Sankey } from "effect-diagram/types/sankey"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as FiberDiagnostics from "effect/FiberDiagnostics"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { branching, nested } from "./drag-models.ts"

/** The middle of a part's main mark. */
const centre = (scene: Scene.Scene, part: string): Scene.Point => {
  const mark = Drag.mainMarks(scene).get(part)
  expect(mark).toBeDefined()
  const b = Scene.bounds(mark === undefined ? [] : [mark])
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
const gap = (a: Scene.Point, b: Scene.Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** Turns enough for any fiber that could run to have run. */
const turns = (n: number) => Effect.forEach(Array.range(1, n), () => Effect.yieldNow, { concurrency: 1, discard: true })

/** The fibers a supervised region left alive, past the one asking. */
const leftAlive = (diagnostics: FiberDiagnostics.FiberDiagnostics) =>
  Effect.gen(function*() {
    yield* FiberDiagnostics.settle(diagnostics)
    const self = yield* Effect.fiberId
    return Array.filter(FiberDiagnostics.snapshotUnsafe(diagnostics), (entry) => entry.fiber.id !== self)
  })

const KB = Kanban.guide.example as KanbanModel
const DOCS = "cards/docs"
const moveDone: Diagram.Choice = {
  key: "to:done",
  gesture: "into",
  label: "Move to Done",
  patch: [{ op: "replace", path: "/cards/docs/column", value: "done" }],
  layout: []
}
const moveTodo: Diagram.Choice = {
  key: "to:todo",
  gesture: "into",
  label: "Back to Todo",
  patch: [{ op: "replace", path: "/cards/docs/column", value: "todo" }],
  layout: []
}
const stay: Diagram.Choice = { key: "stay", gesture: "custom", label: "Stay", patch: [], layout: [] }

/** A session on the Kanban example's docs card, pressed at `at`, dragging `spec` (a page's drag over the type's). */
const onDocs = (scene: Scene.Scene, at: Scene.Point, spec: Drag.Spec<KanbanModel, Diagram.Choice>) =>
  Drag.start(DragTarget.make(Kanban, { drag: () => spec }), {
    state: KB,
    scene,
    part: DOCS,
    pointer: Drag.sample(at, 0, 0)
  })

/** The session moved to `at` as its `seq`-th sample, every render behind it landed: the preview then. */
const moveTo = <A>(session: Drag.Session<KanbanModel, A>, at: Scene.Point, seq: number) =>
  Effect.gen(function*() {
    yield* session.move(Drag.sample(at, seq, 16 * seq))
    yield* session.awaitSettled
    return yield* session.latest
  })

/**
 * The docs card dragged toward Done by `spec`, every render of it failing (a defect, not an interrupt) once `gate`
 * opens: the target, and how many renders ran.
 */
const failing = (spec: Drag.Spec<KanbanModel, Diagram.Choice>, gate: Effect.Effect<void>) => {
  const ran = { calls: 0 }
  const target: Diagram.DragTarget<KanbanModel> = {
    ...DragTarget.make(Kanban, { drag: () => spec }),
    render: () =>
      Effect.andThen(
        gate,
        Effect.sync(() => {
          ran.calls++
          throw new Error("boom")
        })
      )
  }
  return { target, ran }
}

/** What the drag shows once settled, and what a drop lands on. */
const outcome = (s: Drag.Session<KanbanModel, Diagram.Choice>) =>
  Effect.gen(function*() {
    yield* s.awaitSettled
    return { shown: (yield* s.latest).matchId, drop: yield* s.drop }
  })

/** A refused state: nothing shown, nothing to drop on. */
const REFUSED = { shown: "", drop: Option.none() }

layer(Testing.TestTextMetrics.layer())("Drag.start on diagrams", (it) => {
  it.effect("renders the states behind the pointer nearest first", () =>
    Effect.gen(function*() {
      const model = branching(12) as Model
      const { scene } = yield* Diagram.draw(Flowchart, model)
      const base = DragTarget.make(Flowchart)
      const part = "edges/n2->n5"
      // A line's end reaches every other node. Pressed at its `to` end: where that end goes in each state, read off
      // the state drawn, and the node it goes to.
      const at = Option.getOrThrow(Option.fromUndefinedOr(Drag.grabPoint(scene, part, { _tag: "End", end: "to" })))
      const ends = Array.filter(Drag.reach(base.specAt(model, scene, part, at)), (c) => c.gesture === "end")
      const nodeOf = (c: Diagram.Choice) => {
        const op = c.patch[0]
        return op !== undefined && "value" in op && typeof op.value === "string" ? op.value : ""
      }
      const placed = yield* Effect.forEach(
        ends,
        (c) => Effect.map(Drag.targetOf(base, model, scene, part, at, c), (p) => ({ node: nodeOf(c), d: gap(p, at) })),
        { concurrency: 1 }
      )
      expect(placed.length).toBeGreaterThan(6)
      const nearest = Array.map(
        Array.take(Array.sort(placed, Order.mapInput(Order.Number, (p: { readonly d: number }) => p.d)), 6),
        (p) => p.node
      )
      // The order the renders start in: each state by the node its line's end goes to.
      const line = Array.findFirstIndex(model.edges, (e) => e.from === "n2" && e.to === "n5").pipe(Option.getOrThrow)
      const started: Array<string> = []
      const recorded: Diagram.DragTarget<Model> = {
        ...base,
        render: (m, from) =>
          Effect.suspend(() => {
            const to = m.edges[line]?.to ?? ""
            if (!started.includes(to)) started.push(to)
            return base.render(m, from)
          })
      }
      yield* Effect.scoped(Effect.gen(function*() {
        const session = yield* Drag.start(recorded, { state: model, scene, part, pointer: Drag.sample(at, 0, 0) })
        yield* session.awaitSettled
      }))
      expect(started.length).toBeGreaterThan(4)
      // The first four started are among the six whose end lands nearest the press.
      for (const node of Array.take(started, 4)) expect(nearest).toContain(node)
    }))

  it.effect("a drop stops the renders: nothing the session forked runs on, its scope still open", () =>
    Effect.gen(function*() {
      const model = nested(14) as Model
      const { scene } = yield* Diagram.draw(Flowchart, model)
      const at = centre(scene, "nodes/n4")
      const base = DragTarget.make(Flowchart)
      // Every render runs for ever once it has said it started.
      const started: Array<number> = []
      const stuck: Diagram.DragTarget<Model> = {
        ...base,
        render: () => Effect.andThen(Effect.sync(() => started.push(1)), Effect.never)
      }
      const diagnostics = FiberDiagnostics.makeUnsafe()
      const alive = yield* Effect.scoped(Effect.gen(function*() {
        const session = yield* Drag.start(stuck, {
          state: model,
          scene,
          part: "nodes/n4",
          pointer: Drag.sample(at, 0, 0)
        })
        yield* session.move(Drag.sample({ x: at.x + 30, y: at.y + 20 }, 1, 16))
        yield* turns(50)
        expect(started.length).toBeGreaterThan(0)
        yield* session.drop
        return yield* leftAlive(diagnostics)
      })).pipe(Effect.withSupervisor(diagnostics))
      expect(alive).toEqual([])
    }))

  it.effect("public combinators: dropTarget, whenFar, withSnapRadius, switchToStateAndFollow, withChaining, during", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.draw(Kanban, KB)
      const cardAt = centre(scene, DOCS)
      const doneAt = centre(scene, "columns/done")
      const key = (p: Drag.Preview<Diagram.Choice>) => Option.map(p.shown, (c) => c.key)

      // dropTarget, in the start's drawing: the pointer inside the Done column's box as pressed matches it.
      const zone = Drag.closest([
        Drag.fixed<KanbanModel, Diagram.Choice>(stay, { guess: cardAt }),
        Drag.dropTarget<KanbanModel, Diagram.Choice>("columns/done", moveDone, { in: "start" })
      ])
      const dropped = yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* onDocs(scene, cardAt, zone)
        yield* moveTo(s, doneAt, 1)
        return yield* s.drop
      }))
      expect(Option.map(dropped, (c) => c.key)).toEqual(Option.some("to:done"))

      // whenFar: the state near its target (guessed where it is drawn), the background once the pointer is past the gap.
      const there = yield* Drag.targetOf(DragTarget.make(Kanban), KB, scene, DOCS, cardAt, moveDone)
      const far = Drag.fixed<KanbanModel, Diagram.Choice>(moveDone, { guess: there }).pipe(
        Drag.whenFar(Drag.fixed<KanbanModel, Diagram.Choice>(stay, { guess: cardAt }), { gapIn: 20, gapOut: 20 })
      )
      const farKeys = yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* onDocs(scene, cardAt, far)
        yield* s.awaitSettled
        const near = key(yield* moveTo(s, there, 1))
        const away = key(yield* moveTo(s, { x: there.x + 200, y: there.y + 200 }, 2))
        return { near, away, drop: yield* s.drop }
      }))
      expect(farKeys).toEqual({ near: Option.some("to:done"), away: Option.none(), drop: Option.none() })

      // withSnapRadius: a floating card within the radius of its state's target is drawn where that state puts it.
      const snap = Drag.fixed<KanbanModel, Diagram.Choice>(moveDone, { guess: doneAt }).pipe(
        Drag.withFloating,
        Drag.withSnapRadius(40)
      )
      const placedDone = yield* DragTarget.make(Kanban).render(
        Option.getOrThrow(DragTarget.make(Kanban).apply(KB, moveDone)),
        scene
      )
      const doneBox = Scene.bounds([Drag.mainMarks(placedDone).get(DOCS)!])
      const snapped = yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* onDocs(scene, cardAt, snap)
        yield* s.awaitSettled
        return yield* moveTo(s, { x: there.x + 10, y: there.y }, 1)
      }))
      const snappedBox = Scene.bounds([Drag.mainMarks(snapped.scene).get(DOCS)!])
      expect(snappedBox.x).toBeCloseTo(doneBox.x, 1)

      // switchToStateAndFollow: once Done is reached the drag goes on from it, its follow-up's state chained after it.
      const follow = Drag.closest([
        Drag.fixed<KanbanModel, Diagram.Choice>(stay, { guess: cardAt }),
        Drag.switchToStateAndFollow<KanbanModel, Diagram.Choice>(
          moveDone,
          () => Drag.fixed<KanbanModel, Diagram.Choice>(moveTodo, { guess: cardAt })
        )
      ])
      const switched = yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* onDocs(scene, cardAt, follow)
        yield* s.awaitSettled
        const atDone = yield* moveTo(s, there, 1)
        const back = yield* moveTo(s, cardAt, 2)
        return { epochs: [atDone.epoch, back.epoch], drop: yield* s.drop }
      }))
      expect(switched.epochs[0]).toBeGreaterThan(0)
      expect(Option.map(switched.drop, (c) => [c.key, c.patch.length])).toEqual(Option.some(["to:done>to:todo", 2]))

      // withChaining: the drag goes on from each state it reaches, in a new epoch; its states are its spec's.
      const chain = Drag.closest<KanbanModel, Diagram.Choice>([
        Drag.fixed(stay, { guess: cardAt }),
        Drag.fixed(moveDone, { guess: doneAt })
      ]).pipe(Drag.withChaining)
      expect(Array.map(Drag.reach(chain), (c) => c.key)).toEqual(["stay", "to:done"])
      const chained = yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* onDocs(scene, cardAt, chain)
        yield* s.awaitSettled
        return yield* moveTo(s, there, 1)
      }))
      expect(chained.epoch).toBeGreaterThan(0)

      // during: what the drag shows is decorated; what a drop does is not.
      const decorated = Drag.fixed<KanbanModel, Diagram.Choice>(stay, { guess: cardAt }).pipe(
        Drag.during((sc: Scene.Scene) => ({ ...sc, description: `${sc.description}|overlay` }))
      )
      const shown = yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* onDocs(scene, cardAt, decorated)
        // Out of the tremor radius (2 px) and back, so the state is matched: a press held within it matches nothing,
        // and shows the start undecorated (drag-semantics 1).
        yield* moveTo(s, { x: cardAt.x + 3, y: cardAt.y }, 1)
        const p = yield* moveTo(s, cardAt, 2)
        return { description: p.scene.description, drop: yield* s.drop }
      }))
      expect(String.endsWith(shown.description, "|overlay")).toBe(true)
      expect(shown.drop).toEqual(Option.none())

      // withBranchTransition: the branch transition a spec asks for.
      const branched = Drag.fixed<KanbanModel, Diagram.Choice>(stay, { guess: cardAt }).pipe(
        Drag.withBranchTransition({ duration: 120, curve: "linear" })
      )
      expect(Drag.transitions(branched).branch).toEqual({ duration: 120, curve: "linear" })
    }))
})

layer(Testing.TestTextMetrics.layer())("Drag.start on diagrams", (it) => {
  it.effect("during and onDrop compose inner-before-outer (bug #13)", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.draw(Kanban, KB)
      const cardAt = centre(scene, DOCS)
      const base: Diagram.Choice = { ...moveDone, label: "base" }
      const spec = Drag.fixed<KanbanModel, Diagram.Choice>(base, { guess: cardAt }).pipe(
        Drag.during((sc: Scene.Scene) => ({ ...sc, description: `${sc.description}>inner` })),
        Drag.during((sc: Scene.Scene) => ({ ...sc, description: `${sc.description}>outer` })),
        Drag.onDrop((c: Diagram.Choice) => ({ ...c, label: `${c.label}>inner` })),
        Drag.onDrop((c: Diagram.Choice) => ({ ...c, label: `${c.label}>outer` }))
      )
      const p = yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* onDocs(scene, cardAt, spec)
        // Out of the tremor radius and back, so the state is matched (drag-semantics 1).
        yield* moveTo(s, { x: cardAt.x + 3, y: cardAt.y }, 1)
        return yield* moveTo(s, cardAt, 2)
      }))
      expect(String.endsWith(p.scene.description, ">inner>outer")).toBe(true)
      expect(Option.map(p.choice, (c) => c.label)).toEqual(Option.some("base>inner>outer"))
    }))

  it("transitions finds a withBranchTransition nested inside closest (bug #14)", () => {
    const nestedSpec = Drag.closest([
      Drag.fixed<KanbanModel, Diagram.Choice>(stay).pipe(Drag.withBranchTransition({ duration: 90 }))
    ])
    expect(Drag.transitions(nestedSpec).branch).toEqual({ duration: 90 })
  })

  it("a held line follows a moved `source` end, a repeat moved off its ends keeping no #N (bug #15)", () => {
    // A sankey link is grabbed by its band's body, so which end moved is read off the patch: its `source` field.
    const body: Drag.Grab = { _tag: "Body", u: 0.5, v: 0.5 }
    const fromC: Diagram.Choice = {
      key: "end:source:nodes/c",
      gesture: "end",
      label: "Connect from c",
      patch: [{ op: "replace", path: "/links/a->b/source", value: "c" }],
      layout: []
    }
    const sankey = DragTarget.make(Sankey)
    // The state each move applies to: two links from a to b, the second keyed `a->b#2`.
    const flows = {
      nodes: [{ name: "a" }, { name: "b" }, { name: "c" }],
      links: [{ source: "a", target: "b", value: 1 }, { source: "a", target: "b", value: 2 }]
    }
    expect(sankey.heldAfter?.("links/a->b", fromC, body, flows)).toBe("links/c->b")
    // The second link moved from c is the first from c to b: no #N.
    const secondFromC: Diagram.Choice = {
      ...fromC,
      patch: [{ op: "replace", path: "/links/a->b#2/source", value: "c" }]
    }
    expect(sankey.heldAfter?.("links/a->b#2", secondFromC, body, flows)).toBe("links/c->b")
    // The first link moved from c, not the second, which is the one link from a to b then: `a->b`.
    expect(sankey.heldAfter?.("links/a->b#2", fromC, body, flows)).toBe("links/a->b")
    const fromZ: Diagram.Choice = {
      key: "end:from:nodes/z",
      gesture: "end",
      label: "Connect from z",
      patch: [{ op: "replace", path: "/edges/a->b#3/from", value: "z" }],
      layout: []
    }
    // Three lines from a to b, told apart by their words: the third is keyed `a->b#3`.
    const lines: Model = {
      nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "z", label: "Z" }],
      edges: Array.map(["1", "2", "3"], (label) => ({ from: "a", to: "b", label }))
    }
    expect(DragTarget.make(Flowchart).heldAfter?.("edges/a->b#3", fromZ, body, lines)).toBe("edges/z->b")
  })

  it.effect("a line's ends are read through its transform, and a sample that is no point moves nothing", () =>
    Effect.gen(function*() {
      const pathScene = Scene.overlay(Scene.empty(100, 100), [
        {
          _tag: "Path",
          id: "edges/a->b",
          part: "edges/a->b",
          role: "edge",
          outline: Scene.cubicOutline([{ points: [0, 0, 10, 0, 20, 0, 30, 0], closed: false }]),
          transform: [1, 0, 0, 1, 50, 25]
        }
      ])
      expect(Drag.grabPoint(pathScene, "edges/a->b", { _tag: "End", end: "from" })).toEqual({ x: 50, y: 25 })
      expect(Drag.grabPoint(pathScene, "edges/a->b", { _tag: "End", end: "to" })).toEqual({ x: 80, y: 25 })
      expect(Drag.grabOf(pathScene, "edges/a->b", { x: 79, y: 25 }, true)).toEqual({ _tag: "End", end: "to" })
      // Pressed at the from end; then two samples that are no point: the pointer stays where it was pressed.
      const still = Drag.target<{ readonly at: number }>({
        render: () => pathScene,
        specAt: () => Drag.state({ at: 1 }, { guess: { x: 80, y: 25 } })
      })
      const pointer = yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* Drag.start(still, {
          state: { at: 0 },
          scene: pathScene,
          part: "edges/a->b",
          pointer: Drag.sample({ x: 50, y: 25 }, 0, 0)
        })
        yield* s.move(Drag.sample({ x: globalThis.Number.NaN, y: 10 }, 1, 16))
        yield* s.move(Drag.sample({ x: globalThis.Number.POSITIVE_INFINITY, y: 10 }, 2, 32))
        yield* s.awaitSettled
        return (yield* s.latest).pointer
      }))
      expect(pointer).toEqual({ x: 50, y: 25 })
    }))

  it.effect("a render that fails runs once, not again for ever, and the drag settles", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.draw(Kanban, KB)
      const cardAt = centre(scene, DOCS)
      const doneAt = centre(scene, "columns/done")
      const { ran, target } = failing(Drag.closest([Drag.fixed(moveDone, { guess: doneAt })]), Effect.void)
      const settled = yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* Drag.start(target, { state: KB, scene, part: DOCS, pointer: Drag.sample(cardAt, 0, 0) })
        yield* s.move(Drag.sample(doneAt, 1, 16))
        // Settled, or a thousand turns on: a render run again for ever never settles.
        yield* Effect.raceFirst(s.awaitSettled, turns(1000))
        return (yield* s.latest).settled
      }))
      expect({ calls: ran.calls, settled }).toEqual({ calls: 1, settled: true })
    }))

  it.effect(
    "a state whose render fails after the match picked it is never shown nor dropped on",
    () =>
      Effect.gen(function*() {
        const { scene } = yield* Diagram.draw(Kanban, KB)
        const cardAt = centre(scene, DOCS)
        const doneAt = centre(scene, "columns/done")
        const open = yield* Deferred.make<void>()
        const spec = Drag.closest([Drag.fixed<KanbanModel, Diagram.Choice>(moveDone, { guess: doneAt })])
        const { target } = failing(spec, Deferred.await(open))
        const after = yield* Effect.scoped(Effect.gen(function*() {
          const s = yield* Drag.start(target, { state: KB, scene, part: DOCS, pointer: Drag.sample(cardAt, 0, 0) })
          // The move matched while the render runs; then the render fails.
          yield* s.move(Drag.sample(doneAt, 1, 16))
          yield* turns(50)
          yield* Deferred.succeed(open, undefined)
          return yield* outcome(s)
        }))
        expect(after).toEqual(REFUSED)
      })
  )

  it.effect(
    "a state alone at its spec's root, its render failed, is not shown nor dropped on",
    () =>
      Effect.gen(function*() {
        const { scene } = yield* Diagram.draw(Kanban, KB)
        const cardAt = centre(scene, DOCS)
        const doneAt = centre(scene, "columns/done")
        const { target } = failing(Drag.fixed<KanbanModel, Diagram.Choice>(moveDone, { guess: doneAt }), Effect.void)
        const after = yield* Effect.scoped(Effect.gen(function*() {
          const s = yield* Drag.start(target, { state: KB, scene, part: DOCS, pointer: Drag.sample(cardAt, 0, 0) })
          // The press's render fails first; the move is matched after it.
          yield* turns(50)
          yield* s.move(Drag.sample(doneAt, 1, 16))
          return yield* outcome(s)
        }))
        expect(after).toEqual(REFUSED)
      })
  )
})
