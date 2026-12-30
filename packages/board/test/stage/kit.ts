/**
 * What the stage's tests share: a stage over m2-drag's slider (`../drag/slider.ts`: a 10 × 10 knob centred at
 * (value, 50) on a 300 × 100 track, so every place is known by hand), its inputs in view px, bounded waits on what it
 * shows, and the planted mutants each test must reject: a stage with one thing broken, made by rewriting what reaches
 * the real one.
 */
import * as Stage from "@effect-diagram/board/Stage"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import { expect } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { sample, sceneAt, type Slider, slider, stops } from "../drag/slider.ts"

/** `Stage.Interaction` over any action, so its guards narrow one over the action at hand. */
interface InteractionOf extends Data.TaggedEnum.WithGenerics<1> {
  readonly taggedEnum: Stage.Interaction<this["A"]>
}

/** Whether the stage's pointer drags a part. */
const isDragging = /*#__PURE__*/ Data.taggedEnum<InteractionOf>().$is("Dragging")

/** Whether the stage's pointer or keys are on a part. */
export const isHover = /*#__PURE__*/ Data.taggedEnum<InteractionOf>().$is("Hover")

/** A slider that may be locked. */
export interface Lock extends Slider {
  readonly locked: boolean
}

const LOCKED = sceneAt(50)

/**
 * A lock whose drawing says nothing of whether it is locked: at 50 it is one scene, either way. Locked, its knob's drag
 * leads back to where it is; unlocked, to 50 and 150.
 */
export const lock: Drag.Target<Lock> = Drag.target({
  render: ({ value }) => value === 50 ? LOCKED : sceneAt(value),
  specAt: (state) =>
    Drag.closest(Array.map(state.locked ? [state.value] : [50, 150], (value) => Drag.state({ ...state, value })))
})

/** Cards in a row by their names, each at its x. */
export type Cards = Readonly<Record<string, number>>

/** Cards drawn 10 × 10 about (x, 50), each its own part. */
export const cardsAt = (cards: Cards): Scene.Scene => ({
  ...Scene.empty(300, 100),
  marks: Array.map(
    Record.toEntries(cards),
    ([part, x]) => ({ _tag: "Rect", id: part, part, role: "node", x: x - 5, y: 45, width: 10, height: 10 })
  )
})

/** Cards that go 40 right, by a target that throws of a card its state has not, as a page's own may. */
export const cards: Drag.Target<Cards> = Drag.target({
  render: cardsAt,
  specAt: (state: Cards, _, part) => {
    const x = Option.getOrThrow(Record.get(state, part))
    return Drag.closest([Drag.state(state), Drag.state<Cards>({ ...state, [part]: x + 40 })])
  }
})

type PointerTag = "Down" | "Move" | "Up" | "Cancel"
type Key = Extract<Stage.Input, { readonly _tag: "Key" }>["key"]

/** A pointer event at (x, y) view px, the `seq`-th sample, from pointer 1 unless given. */
export const pointerAt = (tag: PointerTag) => (x: number, seq: number, pointer = 1, y = 50): Stage.Input => ({
  _tag: tag,
  sample: sample(x, seq, y),
  pointer
})
export const down = pointerAt("Down")
export const move = pointerAt("Move")
export const up = pointerAt("Up")
export const cancel = pointerAt("Cancel")

export const key = (k: Key, shift?: boolean): Stage.Input =>
  shift === undefined ? { _tag: "Key", key: k } : { _tag: "Key", key: k, shift }

export const wheel = (at: { readonly x: number; readonly y: number }, deltaY: number, deltaX = 0, ctrl?: boolean) =>
  ({ _tag: "Wheel", at, deltaX, deltaY, ...(ctrl === undefined ? {} : { ctrl }) }) satisfies Stage.Input

/** The slider's stage, at 50 unless given, dragging between the stops 50, 150 and 250 unless given another drag. */
export const stageOf = (options?: {
  readonly state?: Slider | undefined
  readonly spec?: ((state: Slider) => Drag.Spec<Slider>) | undefined
  readonly camera?: Stage.CameraOptions | undefined
  readonly tools?: ReadonlyArray<Stage.Tool> | undefined
}) =>
  Stage.make({
    state: options?.state ?? { value: 50 },
    target: slider({ spec: options?.spec ?? (() => stops()) }),
    camera: options?.camera,
    tools: options?.tools
  })

/** The first interaction that passes `ok`, the one now included: waited for, 2 s at most (a wait that hangs fails). */
export const showing = <S, A>(stage: Stage.Stage<S, A>, ok: (i: Stage.Interaction<A>) => boolean) =>
  SubscriptionRef.changes(stage.interaction).pipe(
    Stream.filter(ok),
    Stream.runHead,
    Effect.flatMap(Option.match({ onNone: () => Effect.die("the interaction ended"), onSome: Effect.succeed })),
    Effect.timeout("2 seconds")
  )

/** The drag's settled preview for sample `seq` or later, in `epoch` (0 unless given). */
export const answered = <S, A>(stage: Stage.Stage<S, A>, seq: number, epoch = 0) =>
  Effect.flatMap(
    showing(
      stage,
      (i) => isDragging(i) && i.preview.pointerSeq >= seq && i.preview.epoch === epoch && i.preview.settled
    ),
    (i) => (isDragging(i) ? Effect.succeed(i.preview) : Effect.die("not dragging"))
  )

/** What a preview chooses and shows, as slider values. */
export const valuesOf = (p: Drag.Preview<Slider>) => ({
  choice: Option.getOrUndefined(p.choice)?.value,
  shown: Option.getOrUndefined(p.shown)?.value
})

/** The real stage with its inputs rewritten on the way in: each input becomes the ones `rewrite` gives, in order. */
export const rewriting = <S, A>(
  stage: Stage.Stage<S, A>,
  rewrite: (input: Stage.Input) => ReadonlyArray<Stage.Input>
): Stage.Stage<S, A> => ({
  ...stage,
  input: (event) => Effect.forEach(rewrite(event), stage.input, { concurrency: 1, discard: true })
})

/** A check that must fail: on a planted mutant, its assertions or its bounded waits. */
export const rejects = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(check), (exit) => expect(Exit.isFailure(exit)).toBe(true))
