/**
 * A board as a film's host (DESIGN-3 §15): its parts as the stage, its view as the screen, and its pointer as the
 * input. The stage is the board's scene as a reader would point at it, read again whenever the board's model or scene
 * changes (never on a drag's frames, which are the board's own); the screen is the picture a film shows over the
 * board's view; and a contact reaches the board as a pointer would: a grip is `Down`, the held point each frame a
 * `Move`, a drop `Up`, a press `Down` then `Up`, a hover a `Move`. A drop that names a part to land in is checked
 * against the board's model once the board has handled it: a part its model puts elsewhere fails the drop (§11).
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Part from "@effect-diagram/doc/Part"
import * as Host from "@effect-diagram/motion/Host"
import type * as Script from "@effect-diagram/motion/Script"
import * as Stage from "@effect-diagram/motion/Stage"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { type Viewed, viewOf } from "./board.ts"
import type { Board, Input, StageOptions } from "./boardTypes.ts"
import { middle } from "./input.ts"

/** The film's hand on a board: one pointer. */
const POINTER = 1

/** A board's part as the stage names it: `name#key` under a name, else its key. */
export const stageKey = (options: StageOptions | undefined, key: string): string =>
  options?.name === undefined ? key : `${options.name}#${key}`

/** A stage's part as the board keys it: none for a part of another board, under a name. */
export const boardKey = (options: StageOptions | undefined, part: string): Option.Option<string> => {
  const name = options?.name
  if (name === undefined) return Option.some(part)
  return String.startsWith(part, `${name}#`) ? Option.some(String.slice(part, name.length + 1)) : Option.none()
}

/** A board's scene read as a stage: each part's box and label, each box's top a surface, the whole scene in view. */
export const snapshotOf = (scene: Scene.Scene, options?: StageOptions): Stage.Snapshot => {
  const parts = HashMap.fromIterable(
    Array.map(Scene.parts(scene), (p): readonly [string, Stage.Shape] => [stageKey(options, p.part), {
      box: p.box,
      label: p.label
    }])
  )
  return { parts, surfaces: Stage.tops(parts), view: { x: 0, y: 0, width: scene.width, height: scene.height } }
}

/** The board's own reading of itself, or a defect: every board is made by `Board.make`. */
export const viewedOf = (board: object): Viewed =>
  Option.getOrThrowWith(
    Option.fromNullishOr(viewOf(board)),
    () => new Error("a board host needs a board made by Board.make")
  )

/** A board's parts as a stage, read again whenever its model or scene changes. */
export const stage = <M>(board: Board<M>, options?: StageOptions): Layer.Layer<Stage.Stage> =>
  Layer.sync(Stage.Stage, () => {
    // One reading for each scene drawn, so a stage read twice between changes is the same reading.
    const read = new WeakMap<Scene.Scene, Stage.Snapshot>()
    const readOf = (scene: Scene.Scene): Stage.Snapshot => {
      const known = read.get(scene)
      if (known !== undefined) return known
      const snapshot = snapshotOf(scene, options)
      read.set(scene, snapshot)
      return snapshot
    }
    return Stage.Stage.of({
      now: Effect.map(SubscriptionRef.get(board.state), (s) => readOf(s.scene)),
      changes: SubscriptionRef.changes(board.state).pipe(
        Stream.map((s) => s.scene),
        Stream.changesWith((a, b) => a === b),
        Stream.map(readOf)
      )
    })
  })

/** A part's record in a model, found by its collection's id field. */
const elementOf = (
  diagram: Diagram.Any,
  model: unknown,
  part: Part.Ref
): Option.Option<{ readonly [k: string]: unknown }> =>
  Option.flatMap(Array.findFirst(Part.keyings(diagram.catalog), (k) => k.key === part.collection), (k) => {
    const all: unknown = Predicate.isObject(model) ? model[part.collection] : undefined
    return Array.isArray(all)
      ? Array.findFirst(
        all,
        (e): e is { readonly [k: string]: unknown } => Predicate.isObject(e) && e[k.id] === part.id
      )
      : Option.none()
  })

/**
 * Where a model puts a part, against the part a drop named: inside it or not, and where it is.
 * @stability unstable
 */
export interface Landed {
  /** Whether the model puts the part in the one the drop named. */
  readonly inside: boolean
  /** The part the model puts it in, by key, or `no part`. */
  readonly where: string
}

/**
 * Where a model puts a part, against the part its drop named: the part its parent field names (a reference marked
 * `parent`, which a drop into a part writes). None where the part's collection has no such field into the named
 * part's collection, or the model has no such part: the model doesn't say.
 */
export const landedIn = (
  diagram: Diagram.Any,
  model: unknown,
  drop: { readonly part: string; readonly into: string }
): Option.Option<Landed> =>
  Option.flatMap(Option.all([Part.fromKey(drop.part), Part.fromKey(drop.into)]), ([part, into]) => {
    const field = Array.findFirst(
      diagram.catalog.refs,
      (r) => r.from === part.collection && r.parent && r.at.length === 1 && Array.contains(r.to, into.collection)
    ).pipe(Option.flatMap((r) => Array.head(r.at)))
    return Option.map(Option.all([field, elementOf(diagram, model, part)]), ([f, e]) => {
      const value: unknown = e[f]
      return { inside: value === into.id, where: typeof value === "string" ? `${into.collection}/${value}` : "no part" }
    })
  })

/** Where a board's model puts a part now, against the part a drop named (`landedIn`). */
export const landed = <M>(
  board: Board<M>,
  drop: { readonly part: string; readonly into: string }
): Effect.Effect<Option.Option<Landed>> =>
  Effect.sync(() => {
    const viewed = viewedOf(board)
    return viewed.hosting((live) => landedIn(live.diagram, viewed.state().model, drop))
  })

const failed = (reason: string) => new Host.HostError({ operation: "perform", reason })

/**
 * A board's pointer as a film's input: a grip presses it, the held point moves it, a drop lets it go and is checked
 * against the board's model once the board has handled it, a press presses and lets go, a hover moves it. A contact
 * with no point touches the middle of the part it names. A board takes no typing and doesn't scroll.
 */
export const input = <M>(board: Board<M>, options?: StageOptions): Layer.Layer<Host.Input> =>
  Layer.sync(Host.Input, () => {
    const viewed = viewedOf(board)
    const send = (_tag: Exclude<Input["_tag"], "Key" | "Cancel">, at: Scene.Point) =>
      board.input({ _tag, at, pointer: POINTER })
    /** Where a contact touches the board: its point, else the middle of the part it names, on the scene now. */
    const touching = (contact: Script.Contact, part: string) =>
      Effect.gen(function*() {
        if (contact.point !== undefined) return contact.point
        const scene = (yield* SubscriptionRef.get(board.state)).scene
        const at = Option.flatMap(boardKey(options, part), (key) => Option.fromNullishOr(middle(scene, key)))
        return yield* Effect.fromOption(at, () => failed(`${part} is not on the board`))
      })
    /** A drop handled, checked against the board's model: the part in the one it names, where the model says. */
    const checked = (part: string, into: string | undefined) =>
      Effect.gen(function*() {
        yield* viewed.handled
        const drop = Option.all({ part: boardKey(options, part), into: boardKey(options, into ?? "") })
        if (into === undefined || Option.isNone(drop)) return
        const landed = viewed.hosting((live) => landedIn(live.diagram, viewed.state().model, drop.value))
        if (Option.isSome(landed) && !landed.value.inside) {
          return yield* failed(`${drop.value.part} is in ${landed.value.where}, not ${drop.value.into}`)
        }
      })
    return Host.Input.of({
      perform: (contact) =>
        Effect.gen(function*() {
          const fact = contact.fact
          switch (fact._tag) {
            case "Typed":
              return yield* failed("a board takes no typing")
            case "Scrolled":
              return yield* failed("a board doesn't scroll")
            case "Hovered":
              return yield* send("Move", yield* touching(contact, fact.part))
            case "Held":
              return yield* send("Down", yield* touching(contact, fact.part))
            case "Pressed": {
              const at = yield* touching(contact, fact.part)
              for (let i = 0; i < (fact.clicks ?? 1); i++) yield* Effect.andThen(send("Down", at), send("Up", at))
              return
            }
            case "Dropped": {
              yield* send("Up", yield* touching(contact, fact.part))
              return yield* checked(fact.part, fact.into)
            }
          }
        }),
      move: (point) => send("Move", point)
    })
  })

/** A board's view as a film's screen: each frame's picture shown over the board, in the board's space. */
export const screen = <M>(board: Board<M>): Layer.Layer<Host.Screen> =>
  Layer.sync(Host.Screen, () => {
    const viewed = viewedOf(board)
    return Host.Screen.of({ show: (frame) => viewed.show(frame.scene) })
  })

/** A board as a film's host: its parts as the stage, its view as the screen, its pointer as the input. */
export const host = <M>(
  board: Board<M>,
  options?: StageOptions
): Layer.Layer<Stage.Stage | Host.Screen | Host.Input> =>
  Layer.mergeAll(stage(board, options), screen(board), input(board, options))
