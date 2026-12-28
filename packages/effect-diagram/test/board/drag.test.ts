/**
 * A node dragged on a board (contract C4's drags, on the new `Drag` through `Options.target`): the flowchart's node b
 * dragged along the catalog's hand path lands the catalog's hand-written patch as one change, one commit, one event
 * and one undo step, `accept` seeing that patch; a refusal lands nothing; undo puts the model back exactly. On the way
 * the board's `interaction` goes Idle, Hover, Dragging with the last move's preview, and Idle again; at zoom 2, the
 * camera centring the scene, the same scene path lands the same choice.
 *
 * Each is shown failing on a planted mutant: a commit that keeps no undo step, one whose undo step puts nothing back, a
 * target whose drop lands one more edit than the choice shown, a target that moves nothing, and a drag that reads the
 * board's camera without its zoom.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Camera from "effect-diagram/Camera"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import type * as Patch from "effect-diagram/Patch"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import type * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { vi } from "vitest"
import type * as Boards from "../../../board/src/internal/board/board.ts"
import * as Commits from "../../../board/src/internal/board/commit.ts"
import type { Commit } from "../../../board/src/internal/board/live.ts"
import { toScene } from "../../../board/src/internal/board/space.ts"
import { breakRules, type Rules } from "../drag/rules.ts"
import { carry, handPath, made, type Model, model, RANK_OF_C, RANK_OF_C_LABEL, target } from "./flow.ts"

vi.mock(
  "../../../board/src/internal/board/space.ts",
  async (real) => (await import("../drag/rules.ts")).broken(await real<object>())
)

/** Whether an event tells an edit. */
const isEdited = /*#__PURE__*/ Data.taggedEnum<Board.Event>().$is("Edited")
/** The interaction's guards. */
const { $is: isInteraction } = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>()
const isDragging = /*#__PURE__*/ isInteraction("Dragging")
const isHover = /*#__PURE__*/ isInteraction("Hover")

const scoped = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(Testing.TestTextMetrics.layer()))

/** The patches of the edits told, in order. */
const edited = (events: ReadonlyArray<Board.Event>) =>
  Array.flatMap(events, (e) => (isEdited(e) ? [[e.version, e.patch, e.by] as const] : []))

/** The model the hand-written patch makes: b in c's rank, ordered before it. */
const RANKED: Model = {
  ...model,
  layout: {
    rules: [
      { _tag: "Rank", targets: ["b", "c"], rank: "same" },
      { _tag: "Order", targets: ["b", "c"], axis: "across" }
    ]
  }
} as Model

const last = (path: ReadonlyArray<Scene.Point>): Scene.Point => path[path.length - 1] ?? { x: 0, y: 0 }

/** Broken: a commit that lands the change and keeps no undo step for it. */
const keepsNoStep: Commit = (live, p) => Commits.commit(live, { ...p, history: (h) => Option.some(h) })

/** Broken: a commit whose undo step puts nothing back. */
const putsNothingBack: Commit = (live, p) =>
  Commits.commit(live, {
    ...p,
    history: (h) =>
      Option.map(p.history(h), (next) => ({ ...next, done: Array.map(next.done, (e) => ({ ...e, inverse: [] })) }))
  })

/** b dragged along the hand path and dropped, the board's mutants at `seams`: what the drag showed, landed and undid. */
const dropped = (seams: Boards.Seams = {}) =>
  scoped(Effect.gen(function*() {
    const m = yield* made({}, model, seams)
    const path = handPath((yield* m.state).scene)
    yield* carry(m, path)
    // Held at the path's end, the drag shows the catalog's drop there: its words and its patch.
    const held = (yield* m.state).interaction
    const shown = isDragging(held) ? Option.getOrUndefined(held.preview.choice) : undefined
    yield* m.send("Up", last(path))
    const s = yield* m.state
    const told = edited(yield* m.told)
    yield* m.board.undo
    const back = yield* m.state
    return {
      shown: [held._tag, shown?.label, shown?.patch],
      landed: [told, s.version, s.model, s.canUndo, s.interaction],
      undone: [back.model, back.canUndo, back.canRedo]
    }
  }))

const DROPPED = {
  shown: ["Dragging", RANK_OF_C_LABEL, RANK_OF_C],
  landed: [[[1, RANK_OF_C, "user"]], 1, RANKED, true, { _tag: "Idle" }],
  undone: [model, false, true]
}

/** The changes `accept` was asked about when b is dropped, refused: each one's target, patch and author; and what landed. */
const refused = (on: Diagram.DragTarget<Model>) =>
  scoped(Effect.gen(function*() {
    const asked: Array<Board.Change<Model>> = []
    const m = yield* made({
      target: on,
      accept: (change) =>
        Effect.sync(() => {
          asked.push(change)
          return Board.rejected("not here")
        })
    })
    const path = handPath((yield* m.state).scene)
    yield* carry(m, path)
    yield* m.send("Up", last(path))
    const s = yield* m.state
    return {
      asked: Array.map(asked, (c) => [c.target, c.patch, c.by]),
      landed: [s.version, s.model, s.canUndo],
      told: Array.map(yield* m.told, (e) => e._tag)
    }
  }))

const REFUSED = { asked: [["model", RANK_OF_C, "user"]], landed: [0, model, false], told: ["Refused"] }

/** Broken: a target whose drop lands one more edit than the choice it showed. */
const oneMore = DragTarget.make(Flowchart, {
  drag: (generated) =>
    Drag.onDrop(generated.all, (choice) => ({
      ...choice,
      patch: [...choice.patch, { op: "replace", path: "/nodes/b/label", value: "Moved" }] satisfies Patch.Patch
    }))
})

/** Broken: a target that moves nothing, every part offered only where it stands. */
const still = DragTarget.make(Flowchart, { drag: (generated) => generated.stay })

/** The board's interaction as b is hovered, pressed, carried along the hand path and dropped: each tag, a drag's seq. */
const interactions = (on: Diagram.DragTarget<Model>) =>
  scoped(Effect.gen(function*() {
    const m = yield* made({ target: on })
    const path = handPath((yield* m.state).scene)
    const seen: Array<string> = []
    const look = Effect.map(m.state, (s) => {
      const i = s.interaction
      seen.push(
        isDragging(i)
          ? `Dragging ${i.part} ${i.preview.pointerSeq}`
          : isHover(i)
          ? `Hover ${i.part}`
          : i._tag
      )
    })
    yield* look
    yield* m.send("Move", path[0] ?? { x: 0, y: 0 })
    yield* look
    yield* carry(m, path)
    yield* look
    yield* m.send("Up", last(path))
    yield* look
    return { seen, sent: path.length + 1 }
  }))

/** The edits b's drop lands at `zoom`, the camera centring the scene, the hand path's scene points sampled where the view shows them. */
const droppedAt = (zoom: number, rules: Rules = {}) =>
  scoped(Effect.gen(function*() {
    yield* Effect.acquireRelease(breakRules(rules), () => breakRules({}))
    const m = yield* made()
    const drawn = (yield* m.state).scene
    yield* SubscriptionRef.set(m.board.camera, Camera.make({ x: drawn.width / 2, y: drawn.height / 2, zoom }))
    for (let n = 0; (yield* m.state).camera.zoom !== zoom; n++) {
      if (n > 10_000) return yield* Effect.die(new Error("the camera did not move"))
      yield* Effect.yieldNow
    }
    const s = yield* m.state
    const path = Array.map(handPath(s.scene), (at) => Board.toScreen(s, at))
    yield* carry(m, path)
    yield* m.send("Up", last(path))
    return edited(yield* m.told)
  }))

/** Broken: a drag that reads the board's camera at its point but without its zoom. */
const zoomless = (camera: Camera.Camera, scene: Scene.Scene): Camera.Camera => {
  const at = toScene({ camera, scene }, { x: 0, y: 0 })
  return Camera.make({ x: at.x, y: at.y, rotate: camera.rotate })
}

describe("a node dragged on a board", () => {
  it.effect("lands the hand-written patch as one commit, one event and one undo step, which puts the model back", () =>
    Effect.gen(function*() {
      expect(yield* dropped()).toEqual(DROPPED)
      expect((yield* dropped({ commit: keepsNoStep })).undone).not.toEqual(DROPPED.undone)
      expect((yield* dropped({ commit: putsNothingBack })).undone).not.toEqual(DROPPED.undone)
    }))

  it.effect("accept sees the choice's patch, and a refusal lands nothing", () =>
    Effect.gen(function*() {
      expect(yield* refused(target)).toEqual(REFUSED)
      expect(yield* refused(oneMore)).not.toEqual(REFUSED)
    }))

  it.effect("a page's target is the one the board drags", () =>
    scoped(Effect.gen(function*() {
      const none: Diagram.DragTarget<Model> = { ...target, apply: () => ({ _tag: "None" }) as never }
      const m = yield* made({ target: none })
      const path = handPath((yield* m.state).scene)
      yield* carry(m, path)
      yield* m.send("Up", last(path))
      expect([(yield* m.state).version, edited(yield* m.told)]).toEqual([0, []])
    })))

  it.effect("interaction goes Idle, Hover, Dragging with the last move's seq, then Idle", () =>
    Effect.gen(function*() {
      // One hover move, the press and the path's moves: the last move is the path.length + 1th sample sent.
      const { seen, sent } = yield* interactions(target)
      expect(seen).toEqual(["Idle", "Hover nodes/b", `Dragging nodes/b ${sent}`, "Idle"])
      expect((yield* interactions(still)).seen).not.toEqual(seen)
    }))

  it.effect("at zoom 2, the camera centring the scene, the same scene path lands the same choice as at zoom 1", () =>
    Effect.gen(function*() {
      const ANSWER = [[1, RANK_OF_C, "user"]]
      expect(yield* droppedAt(1)).toEqual(ANSWER)
      expect(yield* droppedAt(2)).toEqual(ANSWER)
      expect(yield* droppedAt(1, { dragCamera: zoomless })).toEqual(ANSWER)
      expect(yield* droppedAt(2, { dragCamera: zoomless })).not.toEqual(ANSWER)
    }))
})
