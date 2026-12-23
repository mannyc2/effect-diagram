/**
 * A board as a film's host (DESIGN-3 §15): its parts as the page, its view as the screen, and its pointer as the
 * input. The page is the board's scene as a reader would point at it, read again whenever the board's model or scene
 * changes (never on a drag's frames, which are the board's own); the screen is the picture a film shows over the
 * board's view; and a contact reaches the board as a pointer would: a grip is `Down`, the held point each frame a
 * `Move`, a drop `Up`, a press `Down` then `Up`, a hover a `Move`. A drop that names a part to land in is checked
 * against the board's model once the board has handled it: a part its model puts elsewhere fails the drop (§11).
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Part from "@effect-diagram/doc/Part"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Host from "@effect-diagram/motion/Host"
import * as Page from "@effect-diagram/motion/Page"
import type * as Script from "@effect-diagram/motion/Script"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { middle } from "../stage/hand.ts"
import { handled } from "./actor.ts"
import type { Board, PageOptions } from "./boardTypes.ts"
import { docOf, liveOf, show } from "./live.ts"
import { toScreen } from "./space.ts"

/** The film's hand on a board: one pointer. */
const POINTER = 1

/** A board's part as the page names it: `name#key` under a name, else its key. */
export const pageKey = (options: PageOptions | undefined, key: string): string =>
  options?.name === undefined ? key : `${options.name}#${key}`

/** A page's part as the board keys it: none for a part of another board, under a name. */
export const boardKey = (options: PageOptions | undefined, part: string): Option.Option<string> => {
  const name = options?.name
  if (name === undefined) return Option.some(part)
  return String.startsWith(part, `${name}#`) ? Option.some(String.slice(part, name.length + 1)) : Option.none()
}

/** A board's scene read as a page: each part's box and label, each box's top a surface, the whole scene in view. */
export const snapshotOf = (scene: Scene.Scene, options?: PageOptions): Page.Snapshot => {
  const parts = HashMap.fromIterable(
    Array.map(Scene.parts(scene), (p): readonly [string, Page.Shape] => [pageKey(options, p.part), {
      box: p.box,
      label: p.label
    }])
  )
  return { parts, surfaces: Page.tops(parts), view: { x: 0, y: 0, width: scene.width, height: scene.height } }
}

/** A board's parts as a page, read again whenever its model or scene changes. */
export const page = <M>(board: Board<M>, options?: PageOptions): Layer.Layer<Page.Page> =>
  Layer.sync(Page.Page, () => {
    // One reading for each scene drawn, so a page read twice between changes is the same reading.
    const read = new WeakMap<Scene.Scene, Page.Snapshot>()
    const readOf = (scene: Scene.Scene): Page.Snapshot => {
      const known = read.get(scene)
      if (known !== undefined) return known
      const snapshot = snapshotOf(scene, options)
      read.set(scene, snapshot)
      return snapshot
    }
    return Page.Page.of({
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
  Effect.suspend(() => {
    const live = liveOf(board)
    return Effect.map(docOf(live), (doc) => landedIn(live.diagram, doc.model, drop))
  })

const failed = (reason: string) => new Host.HostError({ operation: "perform", reason })

/** A contact's facts, each by its own name. */
const { $match: matchFact } = /*#__PURE__*/ Data.taggedEnum<Script.ContactFact>()

/**
 * A board's pointer as a film's input: a grip presses it, the held point moves it, a drop lets it go and is checked
 * against the board's model once the board has handled it, a press presses and lets go, a hover moves it. A contact
 * with no point touches the middle of the part it names. A board takes no typing and doesn't scroll.
 */
export const input = <M>(board: Board<M>, options?: PageOptions): Layer.Layer<Host.Input> =>
  Layer.sync(Host.Input, () => {
    const live = liveOf(board)
    let seq = 0
    /** The pointer at a scene point, sampled where the board's view shows it, now. */
    const send = (_tag: "Down" | "Move" | "Up", at: Scene.Point) =>
      Effect.gen(function*() {
        const s = yield* SubscriptionRef.get(board.state)
        const sample = Drag.sample(toScreen(s, at), ++seq, yield* Clock.currentTimeMillis)
        yield* board.input({ _tag, sample, pointer: POINTER })
      })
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
        yield* handled(live)
        const drop = Option.all({ part: boardKey(options, part), into: boardKey(options, into ?? "") })
        if (into === undefined || Option.isNone(drop)) return
        const landed = landedIn(live.diagram, (yield* docOf(live)).model, drop.value)
        if (Option.isSome(landed) && !landed.value.inside) {
          return yield* failed(`${drop.value.part} is in ${landed.value.where}, not ${drop.value.into}`)
        }
      })
    return Host.Input.of({
      perform: (contact) =>
        matchFact(contact.fact, {
          Typed: () => Effect.fail(failed("a board takes no typing")),
          Scrolled: () => Effect.fail(failed("a board doesn't scroll")),
          Hovered: (fact) => Effect.flatMap(touching(contact, fact.part), (at) => send("Move", at)),
          Held: (fact) => Effect.flatMap(touching(contact, fact.part), (at) => send("Down", at)),
          Pressed: (fact) =>
            Effect.gen(function*() {
              const at = yield* touching(contact, fact.part)
              for (let i = 0; i < (fact.clicks ?? 1); i++) yield* Effect.andThen(send("Down", at), send("Up", at))
            }),
          Dropped: (fact) =>
            Effect.gen(function*() {
              yield* send("Up", yield* touching(contact, fact.part))
              return yield* checked(fact.part, fact.into)
            })
        }),
      move: (point) => send("Move", point)
    })
  })

/** A board's view as a film's screen: each frame's picture shown over the board, in the board's space. */
export const screen = <M>(board: Board<M>): Layer.Layer<Host.Screen> =>
  Layer.sync(Host.Screen, () => {
    const live = liveOf(board)
    return Host.Screen.of({ show: (frame) => show(live, frame.scene) })
  })

/** A board as a film's host: its parts as the page, its view as the screen, its pointer as the input. */
export const host = <M>(
  board: Board<M>,
  options?: PageOptions
): Layer.Layer<Page.Page | Host.Screen | Host.Input> =>
  Layer.mergeAll(page(board, options), screen(board), input(board, options))
