/**
 * The stage (contract C4, specs/04 §3.3) driven by m2-drag's slider: a press on the knob holds it and starts its drag,
 * the moves show the drag's previews, a release lands `apply`'s result, a cancel or Escape puts the drawing back
 * exactly, a second pointer never touches the first one's drag, the pointer sets `Hover` and `Idle`, inputs are handled
 * in order with `input` answered once handled, `setState` mid-drag rebases the drag, the keys walk, pick up, move and
 * drop, `frames` shows the previews, and closing the scope mid-drag leaves no fiber. Every expected value is worked by
 * hand from the slider's places (the knob at (value, 50)) and the default feel (8 px of stickiness); every check is also
 * run on a planted mutant, which it must reject. Live clock: each wait for a preview is bounded (2 s).
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Scene from "effect-diagram/Scene"
import * as Stage from "effect-diagram/Stage"
import * as ToolState from "effect-diagram/ToolState"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FiberDiagnostics from "effect/FiberDiagnostics"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { ByTag } from "../../../board/src/internal/stage/stageTypes.ts"
import { sceneAt, slider, stops } from "../drag/slider.ts"
import { isRect } from "../tags.ts"
import { answered, cancel, down, key, move, rejects, rewriting, showing, stageOf, up, valuesOf } from "./kit.ts"

/** `Stage.Interaction` over any action, so its guards narrow one over the action at hand. */
interface InteractionOf extends Data.TaggedEnum.WithGenerics<1> {
  readonly taggedEnum: Stage.Interaction<this["A"]>
}

/** The interaction's guards. */
const { $is: isInteraction } = /*#__PURE__*/ Data.taggedEnum<InteractionOf>()
const isDragging = /*#__PURE__*/ isInteraction("Dragging")
const isHover = /*#__PURE__*/ isInteraction("Hover")

/** The inputs' guards, a pointer's events one variant a tag. */
const { $is: isInput } = /*#__PURE__*/ Data.taggedEnum<ByTag<Stage.Input>>()
const isDown = /*#__PURE__*/ isInput("Down")
const isMove = /*#__PURE__*/ isInput("Move")
const isUp = /*#__PURE__*/ isInput("Up")
const isCancel = /*#__PURE__*/ isInput("Cancel")
const isKey = /*#__PURE__*/ isInput("Key")
const isWheel = /*#__PURE__*/ isInput("Wheel")
const isPinch = /*#__PURE__*/ isInput("Pinch")

/** The fibers a supervised region left alive, past the one asking. */
const leftAlive = (diagnostics: FiberDiagnostics.FiberDiagnostics) =>
  Effect.gen(function*() {
    yield* FiberDiagnostics.settle(diagnostics)
    const self = yield* Effect.fiberId
    return Array.filter(FiberDiagnostics.snapshotUnsafe(diagnostics), (entry) => entry.fiber.id !== self)
  })

const valueOf = <A>(stage: Stage.Stage<{ readonly value: number }, A>) =>
  Effect.map(SubscriptionRef.get(stage.state), (s) => s.value)

describe("Stage: a drag", () => {
  /** Pressed on the knob at 50, moved to 140 (150's stop 10 px off, the start's 90), released: 150 lands. */
  const pressMoveRelease = (stage: Stage.Stage<{ readonly value: number }>) =>
    Effect.gen(function*() {
      yield* stage.input(down(50, 0))
      const held = yield* SubscriptionRef.get(stage.interaction)
      expect(isDragging(held) && held.part).toBe("knob")
      yield* stage.input(move(140, 1))
      expect(valuesOf(yield* answered(stage, 1))).toEqual({ choice: 150, shown: 150 })
      expect(yield* SubscriptionRef.get(stage.scene)).toEqual(sceneAt(150))
      yield* stage.input(up(140, 2))
      expect(yield* valueOf(stage)).toBe(150)
      expect(yield* SubscriptionRef.get(stage.scene)).toEqual(sceneAt(150))
      expect(yield* SubscriptionRef.get(stage.interaction)).toEqual({ _tag: "Idle" })
    })

  it.live("press, move and release land apply's result", () =>
    Effect.gen(function*() {
      yield* pressMoveRelease(yield* stageOf())
      // Mutant: the release never reaches the stage.
      const stage = yield* stageOf()
      yield* rejects(pressMoveRelease(rewriting(stage, (i) => (isUp(i) ? [] : [i]))))
    }))

  /** Pressed at 50, shown 150, then ended by `end`: the state stays 50 and the drawing on screen is the first one. */
  const restores = (stage: Stage.Stage<{ readonly value: number }>, end: Stage.Input) =>
    Effect.gen(function*() {
      const first = yield* SubscriptionRef.get(stage.scene)
      yield* stage.input(down(50, 0))
      yield* stage.input(move(140, 1))
      yield* answered(stage, 1)
      yield* stage.input(end)
      expect(yield* valueOf(stage)).toBe(50)
      expect(yield* SubscriptionRef.get(stage.scene)).toBe(first)
      expect(yield* SubscriptionRef.get(stage.interaction)).toEqual({ _tag: "Idle" })
    })

  it.live("a cancel and Escape each put the start back exactly", () =>
    Effect.gen(function*() {
      yield* restores(yield* stageOf(), cancel(140, 2))
      yield* restores(yield* stageOf(), key("Escape"))
      // Mutant: a cancel drops the drag where it is.
      const stage = yield* stageOf()
      yield* rejects(restores(rewriting(stage, (i) => (isCancel(i) ? [up(140, 2)] : [i])), cancel(140, 2)))
    }))

  /** Pointer 2 moves to 250 and lets go mid-drag; pointer 1 then moves to 140 and releases: 150 lands. */
  const secondPointer = (stage: Stage.Stage<{ readonly value: number }>) =>
    Effect.gen(function*() {
      yield* stage.input(down(50, 0, 1))
      yield* stage.input(down(250, 0, 2))
      yield* stage.input(move(250, 1, 2))
      yield* stage.input(up(250, 2, 2))
      expect(yield* valueOf(stage)).toBe(50)
      expect((yield* SubscriptionRef.get(stage.interaction))._tag).toBe("Dragging")
      yield* stage.input(move(140, 3, 1))
      yield* stage.input(up(140, 4, 1))
      expect(yield* valueOf(stage)).toBe(150)
    })

  it.live("a second pointer's events never move the first one's drag", () =>
    Effect.gen(function*() {
      yield* secondPointer(yield* stageOf())
      // Mutant: every pointer's events are taken as pointer 1's.
      const stage = yield* stageOf()
      yield* rejects(
        secondPointer(
          rewriting(
            stage,
            (i) => (isKey(i) || isWheel(i) || isPinch(i) ? [i] : [{ ...i, pointer: 1 }])
          )
        )
      )
    }))

  /** Over the knob (45 to 55 across): Hover; off it: Idle; a cancelled pointer: Idle. */
  const hovers = (stage: Stage.Stage<{ readonly value: number }>) =>
    Effect.gen(function*() {
      yield* stage.input(move(52, 0, 1, 48))
      expect(yield* SubscriptionRef.get(stage.interaction)).toEqual({ _tag: "Hover", part: "knob" })
      yield* stage.input(move(200, 1))
      expect(yield* SubscriptionRef.get(stage.interaction)).toEqual({ _tag: "Idle" })
      yield* stage.input(move(50, 2))
      yield* stage.input(cancel(50, 3))
      expect(yield* SubscriptionRef.get(stage.interaction)).toEqual({ _tag: "Idle" })
    })

  it.live("hover and idle follow the pointer", () =>
    Effect.gen(function*() {
      yield* hovers(yield* stageOf())
      // Mutant: the pointer's moves are lost while nothing is held.
      const stage = yield* stageOf()
      yield* rejects(hovers(rewriting(stage, (i) => (isMove(i) ? [] : [i]))))
    }))

  /** Down, a move to 140 and Up, each offered without waiting, in that order: once the last is answered, 150 is in. */
  const inOrder = (stage: Stage.Stage<{ readonly value: number }>) =>
    Effect.gen(function*() {
      const fibers = yield* Effect.forEach(
        [down(50, 0), move(140, 1), up(140, 2)],
        (i) => Effect.forkChild(stage.input(i), { startImmediately: true }),
        { concurrency: 1 }
      )
      const last = fibers[2]
      if (last !== undefined) yield* Fiber.join(last)
      expect(yield* valueOf(stage)).toBe(150)
    })

  it.live("inputs are handled in order, and input completes once handled", () =>
    Effect.gen(function*() {
      yield* inOrder(yield* stageOf())
      // Mutant: `input` answers before the stage has handled it.
      const stage = yield* stageOf()
      yield* rejects(inOrder({ ...stage, input: (i) => Effect.asVoid(Effect.forkChild(stage.input(i))) }))
    }))

  /**
   * The drag's stops follow the state (a stop 100 below it, itself, 100 above). Pressed at 50, then the state set to
   * 60: the drag goes on from 60 in epoch 1, its choices listed again, where the new start (10 px off) is nearest, so
   * the start is shown, its knob kept where the edit found it on screen, at 50, under the pointer (spec 04 law 14(a));
   * moved to 150 it shows 160 (from 50 it would show 150), and the release lands 160.
   */
  const rebases = (stage: Stage.Stage<{ readonly value: number }>) =>
    Effect.gen(function*() {
      yield* stage.input(down(50, 0))
      yield* stage.setState({ value: 60 })
      const rebased = yield* answered(stage, 0, 1)
      // 60's drawing, its knob kept at 50: the knob alone, as 50's drawing draws it.
      expect([valuesOf(rebased), rebased.scene]).toEqual([{ choice: undefined, shown: undefined }, sceneAt(50)])
      yield* stage.input(move(150, 1))
      expect(valuesOf(yield* answered(stage, 1, 1))).toEqual({ choice: 160, shown: 160 })
      yield* stage.input(up(150, 2))
      expect(yield* valueOf(stage)).toBe(160)
    })

  it.live("setState mid-drag rebases the drag: the held knob stays under the pointer, the drag goes on from the new state", () =>
    Effect.gen(function*() {
      const spec = (s: { readonly value: number }) => stops([s.value - 100, s.value, s.value + 100])
      yield* rebases(yield* stageOf({ spec }))
      // Mutant: a new state cancels the drag in hand (as p4-board's surface did).
      const stage = yield* stageOf({ spec })
      yield* rejects(
        rebases({ ...stage, setState: (s) => Effect.andThen(stage.input(key("Escape")), stage.setState(s)) })
      )
    }))

  /** Tab to the knob, Space picks it up, ArrowRight to the next stop (150), Enter drops it there. */
  const keys = (stage: Stage.Stage<{ readonly value: number }>) =>
    Effect.gen(function*() {
      yield* stage.input(key("Tab"))
      expect(yield* SubscriptionRef.get(stage.interaction)).toEqual({ _tag: "Hover", part: "knob" })
      yield* stage.input(key("Space"))
      yield* stage.input(key("ArrowRight"))
      expect(valuesOf(yield* answered(stage, 1))).toEqual({ choice: 150, shown: 150 })
      yield* stage.input(key("Enter"))
      expect(yield* valueOf(stage)).toBe(150)
    })

  it.live("the keys walk to a part, pick it up, move it to its next target and drop it", () =>
    Effect.gen(function*() {
      yield* keys(yield* stageOf())
      // Mutant: the arrows are lost.
      const stage = yield* stageOf()
      yield* rejects(keys(rewriting(stage, (i) => (isKey(i) && i.key === "ArrowRight" ? [] : [i]))))
    }))

  /** Frames while the knob goes 50 → 150 → 250 and drops: 150's drawing comes before 250's, which is the last. */
  const frames = (stage: Stage.Stage<{ readonly value: number }>) =>
    Effect.gen(function*() {
      const seen: Array<Scene.Scene> = []
      const reading = yield* Effect.forkChild(Stream.runForEach(stage.frames, (s) => Effect.sync(() => seen.push(s))), {
        startImmediately: true
      })
      yield* stage.input(down(50, 0))
      yield* stage.input(move(140, 1))
      yield* answered(stage, 1)
      yield* stage.input(move(240, 2))
      yield* answered(stage, 2)
      yield* stage.input(up(240, 3))
      yield* Fiber.interrupt(reading)
      // Each frame by where it draws the knob's left edge: 145 for 150's drawing, 245 for 250's.
      const knobs = Array.map(seen, (s) => (isRect(s.marks[0]) ? s.marks[0].x : undefined))
      expect(Array.dedupeAdjacent(Array.filter(knobs, (x) => x === 145 || x === 245))).toEqual([145, 245])
      expect(seen.at(-1)).toEqual(sceneAt(250))
    })

  it.live("frames shows the previews' scenes, then the dropped state's", () =>
    Effect.gen(function*() {
      yield* frames(yield* stageOf())
      // Mutant: nothing reaches `frames`.
      const stage = yield* stageOf()
      yield* rejects(frames({ ...stage, frames: Stream.empty }))
    }))

  /** A stage made and dragged in a scope closed mid-drag: no fiber of it runs on. */
  const leaves = (made: Effect.Effect<Stage.Stage<{ readonly value: number }>, never, Scope.Scope>) =>
    Effect.gen(function*() {
      const diagnostics = FiberDiagnostics.makeUnsafe()
      yield* Effect.scoped(Effect.gen(function*() {
        const stage = yield* made
        yield* stage.input(down(50, 0))
        yield* stage.input(move(140, 1))
        yield* answered(stage, 1)
      })).pipe(Effect.withSupervisor(diagnostics))
      expect(yield* leftAlive(diagnostics)).toEqual([])
    })

  it.live("closing the scope mid-drag leaves no fiber running", () =>
    Effect.gen(function*() {
      yield* leaves(stageOf())
      // Mutant: a stage that forks a fiber of its own past its scope.
      yield* rejects(leaves(Effect.tap(stageOf(), () => Effect.forkDetach(Effect.never))))
    }))

  it.live("what waits as the scope closes is answered as done, and so is what is asked after", () =>
    Effect.gen(function*() {
      const scope = yield* Scope.make()
      const drawing = yield* Deferred.make<void>()
      const target = slider({ spec: () => stops() })
      const stage = yield* Scope.provide(scope)(Stage.make({
        state: { value: 50 },
        target: {
          ...target,
          // The drawing of 60 never comes, so the stage's one turn is held.
          render: (state, from) =>
            state.value === 60
              ? Effect.andThen(Deferred.succeed(drawing, undefined), Effect.never)
              : target.render(state, from)
        }
      }))
      const asked = yield* Effect.forEach(
        [stage.setState({ value: 60 }), stage.setState({ value: 70 }), stage.input(down(50, 0))],
        (work) => Effect.forkChild(work, { startImmediately: true }),
        { concurrency: 1 }
      )
      yield* Deferred.await(drawing)
      yield* Scope.close(scope, Exit.void)
      const ends = yield* Effect.timeout(Effect.forEach(asked, Fiber.await, { concurrency: 1 }), "2 seconds")
      expect(ends).toEqual([Exit.void, Exit.void, Exit.void])
      yield* Effect.timeout(stage.input(down(50, 0)), "2 seconds")
      expect([yield* valueOf(stage), yield* SubscriptionRef.get(stage.interaction)]).toEqual([50, { _tag: "Idle" }])
    }))
})

describe("Stage: tools", () => {
  /** A chart that counts what it hears, so a test sees each input reach it, in order. */
  const heard: Array<string> = []
  const listener: ToolState.ToolState<number> = {
    id: "listener",
    on: (input, n) => {
      heard.push(isKey(input) ? input.key : input._tag)
      return ToolState.stay(n + 1)
    }
  }

  /** Down, a move to 140, Up and Tab: the tool hears each once, in order, and the stage handles them as without it. */
  const besides = (made: (tools: ReadonlyArray<Stage.Tool>) => ReturnType<typeof stageOf>) =>
    Effect.gen(function*() {
      heard.length = 0
      let starts = 0
      const tool = ToolState.tool(listener, 0)
      const counted: Stage.Tool = { id: tool.id, start: () => (starts++, tool.start()) }
      const stage = yield* made([counted])
      for (const i of [down(50, 0), move(140, 1), up(140, 2), key("Tab")]) yield* stage.input(i)
      expect([starts, heard]).toEqual([1, ["Down", "Move", "Up", "Tab"]])
      expect(yield* valueOf(stage)).toBe(150)
      expect(yield* showing(stage, isHover)).toEqual({ _tag: "Hover", part: "knob" })
    })

  it.live("each tool is started once and stepped with every input, in order, beside the stage's own handling", () =>
    Effect.gen(function*() {
      yield* besides((tools) => stageOf({ tools }))
      // Mutant: the tools are left unwired.
      yield* rejects(besides(() => stageOf({ tools: [] })))
    }))

  /** What a page's tool throws when it breaks: the very value its caller must see. */
  const broken = new Error("the tool broke")

  /** A tool that breaks on Home and lets every other input by. */
  const brittle = ToolState.tool<number>({
    id: "brittle",
    on: (input, n) => {
      if (isKey(input) && input.key === "Home") throw broken
      return ToolState.stay(n)
    }
  }, 0)

  /**
   * Home, on which the tool breaks, then the knob pressed at 50, moved to 140 and released: Home's caller sees the
   * tool's defect and the stage leaves Home unhandled (still Idle, where Home would walk to the knob), and the drag
   * after it lands 150. Each input is waited for 2 s at most, so a stage that stops answering fails, not hangs.
   */
  const outlives = (stage: Stage.Stage<{ readonly value: number }>) =>
    Effect.gen(function*() {
      const home = yield* Effect.exit(Effect.timeout(stage.input(key("Home")), "2 seconds"))
      expect(Exit.isFailure(home) ? Cause.squash(home.cause) : undefined).toBe(broken)
      expect(yield* SubscriptionRef.get(stage.interaction)).toEqual({ _tag: "Idle" })
      for (const i of [down(50, 0), move(140, 1), up(140, 2)]) yield* Effect.timeout(stage.input(i), "2 seconds")
      expect(yield* valueOf(stage)).toBe(150)
    })

  it.live("a tool that throws fails that input alone: its caller sees the defect, and the stage goes on", () =>
    Effect.gen(function*() {
      yield* outlives(yield* stageOf({ tools: [brittle] }))
      // Mutants: the defect swallowed on its way to the caller, and a stage deaf to presses after it.
      const swallowing = yield* stageOf({ tools: [brittle] })
      yield* rejects(
        outlives({ ...swallowing, input: (i) => Effect.catchDefect(swallowing.input(i), () => Effect.void) })
      )
      yield* rejects(outlives(rewriting(yield* stageOf({ tools: [brittle] }), (i) => (isDown(i) ? [] : [i]))))
    }))
})

describe("Stage: a target that throws on a drop", () => {
  /** What the page's target throws: the very value the release's caller must see. */
  const broken = new Error("the target broke")

  /**
   * The slider between its stops, its drawing of 150 throwing once `armed`. Armed after the drag has shown 150 (the
   * drag drew it then), the throw is the stage's own drawing of the state the release lands. (An `apply` that throws
   * is met first by the drag's own drop check, which ends the drag as landing nothing: the stage puts its drawing back.)
   */
  const drawingBreaks = (armed: { on: boolean }) =>
    Stage.make({
      state: { value: 50 },
      target: slider({
        spec: () => stops(),
        render: (state) => {
          if (armed.on && state.value === 150) throw broken
          return Effect.succeed(sceneAt(state.value))
        }
      })
    })

  /**
   * The knob pressed at 50, moved to 140 and shown at 150, the drawing then armed to break, and released there: the
   * release's caller sees the target's defect, and the stage is as the drag found it, idle on the state 50 drawn as it
   * is. Disarmed, the next drag lands 150. Each input is waited for 2 s at most.
   */
  const recovers = (stage: Stage.Stage<{ readonly value: number }>, armed: { on: boolean }) =>
    Effect.gen(function*() {
      yield* stage.input(down(50, 0))
      yield* stage.input(move(140, 1))
      yield* answered(stage, 1)
      armed.on = true
      const released = yield* Effect.exit(Effect.timeout(stage.input(up(140, 2)), "2 seconds"))
      expect(Exit.isFailure(released) ? Cause.squash(released.cause) : undefined).toBe(broken)
      expect(yield* SubscriptionRef.get(stage.interaction)).toEqual({ _tag: "Idle" })
      expect(yield* SubscriptionRef.get(stage.scene)).toEqual(sceneAt(50))
      expect(yield* valueOf(stage)).toBe(50)
      armed.on = false
      for (const i of [down(50, 3), move(140, 4), up(140, 5)]) yield* Effect.timeout(stage.input(i), "2 seconds")
      expect(yield* valueOf(stage)).toBe(150)
    })

  it.live("a drawing that throws on the drop fails the release alone: the stage is idle, on the state it had", () =>
    Effect.gen(function*() {
      const armed = { on: false }
      yield* recovers(yield* drawingBreaks(armed), armed)
      // Mutant: the defect swallowed on its way to the caller.
      const again = { on: false }
      const swallowing = yield* drawingBreaks(again)
      yield* rejects(
        recovers({ ...swallowing, input: (i) => Effect.catchDefect(swallowing.input(i), () => Effect.void) }, again)
      )
    }))
})
