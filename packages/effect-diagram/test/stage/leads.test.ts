/**
 * What a stage's press and keys hold, and where a drop leaves the keys: a part is held where its drag leads somewhere,
 * and the keys stay on the part they dropped, under the key it has then.
 *
 * Worked by hand:
 * - A share from 0 to 1, its knob a 10 × 10 box centred at (300 × share, 50): no whole step up or down from .5 is
 *   allowed, so its drag lists no action and the keys pass it by, yet the pointer carries it from (150, 50) to
 *   (240, 50), a share of .8. With a step of .1 the keys carry it to .6.
 * - A lock whose drawing says nothing of whether it is locked: a locked one's drag leads back to itself, so a press
 *   leaves it alone, and once it is unlocked, drawn as it was, a press holds it.
 * - The day Wake, Wash, Eat, whose tasks are keyed by their places: Wake carried one place right and dropped is second,
 *   so the keys are on the second task, and Space picks Wake up again. A board's selection is the second task too, and
 *   Eat, selected with it, is the third as it was.
 * - The mouse at rest on the knob at 50, which the keys pick up there, carry to 150 and drop: they are on it still
 *   after a zoom, for which a mouse at rest would find nothing under it.
 * - A blend of the places 50, 150 and 250 is no place of its own: it is said as the target says its value.
 * - Cards at 50, 120 and 200 by a target that throws of a card its state has not: the keys are on the one at 120 when it
 *   is taken away, and go on from the first; a clip shows it again, half in, and a press on it holds nothing.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Stage from "effect-diagram/Stage"
import * as Testing from "effect-diagram/testing"
import { Journey } from "effect-diagram/types/journey"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { KNOB, knobAt, sceneAt, type Slider, slider } from "../drag/slider.ts"
import { answered, type Cards, cards, cardsAt, down, isHover, key, lock, move, stageOf, up } from "./kit.ts"

const now = <S, A>(stage: Stage.Stage<S, A>) => SubscriptionRef.getUnsafe(stage.interaction)
const IDLE = { _tag: "Idle" }

describe("what a stage holds", () => {
  /** A share from 0 to 1, the keys' step as given. */
  const share = (step?: ReadonlyArray<number>) =>
    Drag.target<Slider>({
      render: ({ value }) => sceneAt(value * 300),
      specAt: ({ value }) =>
        Drag.vary<Slider>({
          params: [value],
          action: ([v = 0]) => ({ value: v }),
          guess: ([v = 0]) => knobAt(v * 300),
          constraints: [([v = 0]) => -v, ([v = 0]) => v - 1],
          step
        })
    })

  it.live("a value whose steps are all out of its bounds is still dragged, and passed by the keys", () =>
    Effect.scoped(Effect.gen(function*() {
      const target = share()
      const stage = yield* Stage.make({ state: { value: 0.5 }, target })
      expect(Drag.reach(target.specAt({ value: 0.5 }, sceneAt(150), KNOB, knobAt(150)), target)).toEqual([])
      expect(stage.viewAdapter.moves(KNOB)).toBe(true)
      yield* stage.input(key("ArrowRight"))
      expect(now(stage)).toEqual(IDLE)
      yield* stage.input(down(150, 1))
      yield* stage.input(move(240, 2))
      yield* answered(stage, 2)
      yield* stage.input(up(240, 3))
      expect((yield* SubscriptionRef.get(stage.state)).value).toBeCloseTo(0.8)
    })))

  it.live("a value whose steps are within its bounds is carried by the keys", () =>
    Effect.scoped(Effect.gen(function*() {
      const stage = yield* Stage.make({ state: { value: 0.5 }, target: share([0.1]) })
      yield* stage.input(key("ArrowRight"))
      yield* stage.input(key("Space"))
      yield* answered(stage, 0)
      yield* stage.input(key("ArrowRight"))
      yield* answered(stage, 1)
      yield* stage.input(key("Enter"))
      expect(stage.state.value.value).toBeCloseTo(0.6)
    })))

  it.live("a part that leads nowhere is left alone, and held once a state drawn the same leads somewhere", () =>
    Effect.scoped(Effect.gen(function*() {
      const stage = yield* Stage.make({ state: { value: 50, locked: true }, target: lock })
      const drawing = stage.scene.value
      expect(stage.viewAdapter.moves(KNOB)).toBe(false)
      yield* stage.input(down(50, 1))
      expect(now(stage)._tag).not.toBe("Dragging")
      yield* stage.input(up(50, 2))
      yield* stage.setState({ value: 50, locked: false })
      expect(stage.scene.value).toBe(drawing)
      expect(stage.viewAdapter.moves(KNOB)).toBe(true)
      yield* stage.input(down(50, 3))
      expect(now(stage)._tag).toBe("Dragging")
    })))
})

const task = (name: string): NonNullable<Journey["tasks"]>[number] => ({ name, score: 3, actors: [] })
const day: Journey = { title: "A day", tasks: [task("Wake"), task("Wash"), task("Eat")] }

/** The label of the part keyed `part` in a scene. */
const labelIn = (scene: Scene.Scene, part: string | undefined) =>
  Option.getOrUndefined(Option.map(Array.findFirst(Scene.parts(scene), (p) => p.part === part), (p) => p.label))

describe("where a drop leaves the keys", () => {
  it.live("on the part dropped, under the key its drop gave it", () =>
    Effect.scoped(
      Effect.gen(function*() {
        const stage = yield* Stage.make({ state: day, target: DragTarget.make(Journey) })
        const onTask = () => {
          const i = now(stage)
          return isHover(i) && String.startsWith(i.part, "tasks/") ? i.part : undefined
        }
        for (let i = 0; i < 5 && onTask() === undefined; i++) yield* stage.input(key("ArrowRight"))
        const wake = onTask()
        yield* stage.input(key("Space"))
        yield* answered(stage, 0)
        yield* stage.input(key("ArrowRight"))
        yield* answered(stage, 1)
        yield* stage.input(key("Enter"))
        expect(Array.map(stage.state.value.tasks ?? [], (t) => t.name)).toEqual(["Wash", "Wake", "Eat"])
        const dropped = onTask()
        expect(dropped).not.toBe(wake)
        expect(labelIn(stage.scene.value, dropped)).toBe("Wake")
        yield* stage.input(key("Space"))
        expect(now(stage)).toMatchObject({ _tag: "Dragging", part: dropped })
      }).pipe(Effect.provide(Testing.fixedText()))
    ))

  it.live("and a board's selection there too", () =>
    Effect.scoped(
      Effect.gen(function*() {
        const s = yield* Testing.TestSession.make(Journey)(day, { animate: false, width: 640 })
        const parts = Scene.parts((yield* s.state).scene)
        const named = (label: string) => Array.filter(parts, (p) => p.label === label)
        yield* s.board.select(Array.map([...named("Wake"), ...named("Eat")], (p) => p.part))
        for (const k of ["Space", "ArrowRight", "Enter"] as const) yield* s.key(k)
        const { model, picked, scene, selection } = yield* s.state
        expect(Array.map(model.tasks ?? [], (t) => t.name)).toEqual(["Wash", "Wake", "Eat"])
        expect(Array.map(selection, (part) => labelIn(scene, part))).toEqual(["Wake", "Eat"])
        // Left there by the drag, not picked: nothing is drawn faint for it.
        expect(picked).toBe(false)
      }).pipe(Effect.provide(Testing.fixedText()))
    ))

  it.live("on the part, whatever a mouse rests on", () =>
    Effect.scoped(Effect.gen(function*() {
      const stage = yield* stageOf()
      yield* stage.input(move(50, 0))
      yield* stage.input(key("Space"))
      yield* answered(stage, 0)
      yield* stage.input(key("ArrowRight"))
      yield* answered(stage, 1)
      yield* stage.input(key("Enter"))
      expect(stage.state.value).toEqual({ value: 150 })
      expect(stage.viewAdapter.state.value.selection).toEqual([KNOB])
      yield* stage.input(key("+"))
      expect(now(stage)).toEqual({ _tag: "Hover", part: KNOB })
      // The mouse moved takes the hover back.
      yield* stage.input(move(50, 2))
      expect(now(stage)).toEqual(IDLE)
    })))

  it.live("till the mouse moves, on that same part too, and a view is told", () =>
    Effect.scoped(Effect.gen(function*() {
      const stage = yield* stageOf()
      const ringed = () => stage.viewAdapter.state.value.selection
      yield* stage.input(key("ArrowRight"))
      expect(ringed()).toEqual([KNOB])
      const freed = yield* Stream.runHead(Stream.filter(stage.viewAdapter.changes, () => ringed().length === 0)).pipe(
        Effect.timeoutOption("1 second"),
        Effect.forkScoped({ startImmediately: true })
      )
      yield* stage.input(move(50, 1))
      expect([now(stage), ringed()]).toEqual([{ _tag: "Hover", part: KNOB }, []])
      expect(Option.isSome(yield* Fiber.join(freed))).toBe(true)
    })))
})

it.live("a blend is said in the target's words for it, and in none where it has none", () =>
  Effect.gen(function*() {
    const blend = () =>
      Drag.between(Array.map([50, 150, 250], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) })), {
        join: (_, weighted) => ({ value: Number.sumAll(Array.map(weighted, ([s, w]) => s.value * w)) })
      })
    const said = (words: Partial<Drag.Target<Slider>>) =>
      Effect.scoped(Effect.gen(function*() {
        const stage = yield* Stage.make({ state: { value: 50 }, target: { ...slider({ spec: blend }), ...words } })
        yield* stage.input(down(50, 1))
        yield* stage.input(move(90, 2))
        const { choice, label } = yield* answered(stage, 2)
        return [label, Option.map(choice, (s) => Math.round(s.value))] as const
      }))
    const [label, value] = yield* said({ labelOf: (s) => `Value ${Math.round(s.value)}` })
    expect(Option.some(label)).toEqual(Option.map(value, (v) => `Value ${v}`))
    expect((yield* said({}))[0]).toBe("")
  }))

describe("a part on screen that the state has not", () => {
  it.live("is no part for the keys, which go on from the first", () =>
    Effect.scoped(Effect.gen(function*() {
      const stage = yield* Stage.make<Cards>({ state: { a: 50, b: 120, c: 200 }, target: cards })
      yield* stage.input(key("ArrowRight"))
      yield* stage.input(key("ArrowRight"))
      expect(now(stage)).toEqual({ _tag: "Hover", part: "b" })
      yield* stage.setState({ a: 50, c: 200 })
      yield* stage.input(key("Space"))
      expect(now(stage)._tag).not.toBe("Dragging")
      yield* stage.input(key("ArrowRight"))
      expect(now(stage)).toEqual({ _tag: "Hover", part: "a" })
    })))

  it.live("is none for a board either, whose page's own drag throws of it", () =>
    Effect.scoped(
      Effect.gen(function*() {
        const target = DragTarget.make(Journey)
        const s = yield* Testing.TestSession.make(Journey)(day, {
          animate: false,
          target: {
            ...target,
            specAt: (model, scene, part, at) => {
              if (!Array.some(Scene.parts(scene), (p) => p.part === part)) throw new Error(`no ${part}`)
              return target.specAt(model, scene, part, at)
            }
          }
        })
        const { moves } = s.board.viewAdapter
        expect([moves("tasks/#0"), moves("tasks/#9")]).toEqual([true, false])
      }).pipe(Effect.provide(Testing.fixedText()))
    ))

  it.effect("is not held by a press while a clip shows it", () =>
    Effect.scoped(Effect.gen(function*() {
      const stage = yield* Stage.make<Cards>({ state: { a: 50, c: 200 }, target: cards })
      const clip = Motion.morph(stage.scene.value, cardsAt({ a: 50, b: 120, c: 200 }))
      yield* Effect.forkScoped(stage.play(clip), { startImmediately: true })
      yield* TestClock.adjust("100 millis")
      expect(Array.map(stage.scene.value.marks, (m) => m.part)).toContain("b")
      yield* stage.input(down(120, 1))
      yield* stage.input(move(140, 2))
      expect(now(stage)._tag).not.toBe("Dragging")
    })))
})

it.live("a place whose own `apply` throws is held, and lands nothing", () =>
  Effect.scoped(Effect.gen(function*() {
    const stage = yield* Stage.make<Cards>({
      state: { a: 50 },
      target: {
        ...cards,
        apply: () => {
          throw new Error("no such place")
        }
      }
    })
    yield* stage.input(down(50, 1))
    expect(now(stage)._tag).toBe("Dragging")
    yield* stage.input(move(90, 2))
    yield* stage.input(up(90, 3))
    expect([now(stage)._tag, stage.state.value]).toEqual(["Idle", { a: 50 }])
  })))
