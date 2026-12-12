/**
 * Moves as values: key states one after another, each with the length of the join into it and how far that length
 * may give, a name where a fact may pin it, and the join that blends into it. A move of part of a state is lifted into
 * the whole through an Optic lens, and a layer's move runs alongside the body's. The public `Move` re-exports these.
 */
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import type * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"
import { timingOf } from "./mix.ts"
import type { Join } from "./mixTypes.ts"
import type { Focus, Key, Layer, Length, Move } from "./scriptTypes.ts"

class MoveImpl<S, R> extends Pipeable.Class implements Move<S, R> {
  readonly from: S
  readonly keys: Array.NonEmptyReadonlyArray<Key<S, R>>
  readonly layers: ReadonlyArray<Layer<S, R>>
  constructor(from: S, keys: Array.NonEmptyReadonlyArray<Key<S, R>>, layers: ReadonlyArray<Layer<S, R>>) {
    super()
    this.from = from
    this.keys = keys
    this.layers = layers
  }
}

/** A join's length: `natural`, giving down to `min` and up to `max`, each `natural` unless given. */
export const length = (
  natural: Duration.Input,
  bounds?: { readonly min?: Duration.Input | undefined; readonly max?: Duration.Input | undefined }
): Length => {
  const n = Duration.fromInputUnsafe(natural)
  const min = bounds?.min === undefined ? n : Duration.min(n, Duration.fromInputUnsafe(bounds.min))
  const max = bounds?.max === undefined ? n : Duration.max(n, Duration.fromInputUnsafe(bounds.max))
  return { natural: n, min, max }
}

/** What a key may say besides its state. */
export interface KeyOptions<S, R> {
  /** A moment: what a fact pins (`contact`, `touchdown`), and what an accent or a sound hangs on. */
  readonly name?: string | undefined
  /**
   * The join into it: a `Length`, or a duration that gives no further. Unless given, its join's own, when the join says
   * how long it takes (an arc, a spring that settles, a paced join), and else none.
   */
  readonly length?: Length | Duration.Input | undefined
  /** How the key before becomes this one; the actor's own blend unless given. */
  readonly join?: Join<S, R> | undefined
  /** The actor's named point that matters at this key: what touches at a contact. */
  readonly point?: string | undefined
  /** Frames the line's time stops for once the key is reached: a hit-stop. */
  readonly freeze?: number | undefined
}

const isLength = (u: unknown): u is Length =>
  typeof u === "object" && u !== null && "natural" in u && "min" in u && "max" in u

/** The lengths `key` gave keys that named none: a move made of them asks each one's join how long it takes. */
const unsized = /*#__PURE__*/ new WeakSet<Length>()

/** No length yet: none, until a move asks the key's join. */
const pending = (): Length => {
  const none = length(0)
  unsized.add(none)
  return none
}

/** A key state of a move. */
export const key = <S, R = never>(state: S, options?: KeyOptions<S, R>): Key<S, R> => ({
  state,
  name: Option.fromNullishOr(options?.name),
  length: options?.length === undefined
    ? pending()
    : isLength(options.length)
    ? options.length
    : length(options.length),
  join: Option.fromNullishOr(options?.join),
  point: Option.fromNullishOr(options?.point),
  freeze: Math.max(0, Math.round(options?.freeze ?? 0))
})

/**
 * Keys from a state, each that gave no length given its join's for the way from the key before it, when its join says
 * how long it takes.
 */
const sized = <S, R>(from: S, keys: Array.NonEmptyReadonlyArray<Key<S, R>>): Array.NonEmptyReadonlyArray<Key<S, R>> =>
  Array.mapAccum(keys, from, (before, k) => {
    const timed = Option.flatMap(k.join, (j) => Option.fromNullishOr(j.length))
    return [
      k.state,
      unsized.has(k.length) && Option.isSome(timed) ? { ...k, length: timed.value(before, k.state) } : k
    ] as const
  })[1]

/** A move from a state through its keys, the last the state it goes to. */
export const make = <S, R = never>(from: S, keys: Array.NonEmptyReadonlyArray<Key<S, R>>): Move<S, R> =>
  new MoveImpl(from, sized(from, keys), [])

/** A move that goes nowhere: one key, the state itself, at no length. */
export const still = <S>(state: S): Move<S> => make(state, [key(state)])

/** Whether a move goes nowhere: every key at no length, with no hit-stop. */
export const isStill = <S, R>(move: Move<S, R>): boolean =>
  Array.every(move.keys, (k) => Duration.isZero(k.length.natural) && k.freeze === 0)

/** Where a move's body ends: its last key, without its layers. */
export const bodyEnd = <S, R>(move: Move<S, R>): S => Array.lastNonEmpty(move.keys).state

/** The state a move ends on: its body's last key, with each layer's last part laid over it. */
export const end = <S, R>(move: Move<S, R>): S =>
  Array.reduce(
    move.layers,
    bodyEnd(move),
    (state, layer) => layer.focus.take(Array.lastNonEmpty(layer.keys).state, state)
  )

/** One move, then another from where it ends. */
export const andThen: {
  <S, R2>(that: Move<S, R2>): <R>(self: Move<S, R>) => Move<S, R | R2>
  <S, R, R2>(self: Move<S, R>, that: Move<S, R2>): Move<S, R | R2>
} = /*#__PURE__*/ dual(
  2,
  <S, R, R2>(self: Move<S, R>, that: Move<S, R2>): Move<S, R | R2> =>
    new MoveImpl<S, R | R2>(self.from, Array.appendAll(self.keys, that.keys), [...self.layers, ...that.layers])
)

/** A move with a layer's move running alongside it, on the layer's own track. */
export const alongside: {
  <S, R2>(layer: Layer<S, R2>): <R>(self: Move<S, R>) => Move<S, R | R2>
  <S, R, R2>(self: Move<S, R>, layer: Layer<S, R2>): Move<S, R | R2>
} = /*#__PURE__*/ dual(
  2,
  <S, R, R2>(self: Move<S, R>, layer: Layer<S, R2>): Move<S, R | R2> =>
    new MoveImpl<S, R | R2>(self.from, self.keys, [...self.layers, { ...layer, keys: sized(self.from, layer.keys) }])
)

/** A move whose key named `name` holds the line's time for `frames` frames once reached: a hit-stop. */
export const freeze: {
  (name: string, frames: number): <S, R>(self: Move<S, R>) => Move<S, R>
  <S, R>(self: Move<S, R>, name: string, frames: number): Move<S, R>
} = /*#__PURE__*/ dual(
  3,
  <S, R>(self: Move<S, R>, name: string, frames: number): Move<S, R> =>
    new MoveImpl(
      self.from,
      Array.map(
        self.keys,
        (k) => (Option.contains(k.name, name) ? { ...k, freeze: Math.max(0, Math.round(frames)) } : k)
      ),
      self.layers
    )
)

/** A join of a part lifted into the whole: the rest of the state comes from the key it joins into. */
const lifted = <S, A, R>(inner: Join<A, R>, lens: Optic.Lens<S, A>): Join<S, R> => ({
  ...timingOf(inner, lens.get),
  carries: inner.carries,
  at: (from, to, p) =>
    Effect.map(
      inner.at(lens.get(from), lens.get(to), { share: p.share, length: p.length, velocity: lens.get(p.velocity) }),
      (a) => lens.replace(a, to)
    )
})

/** A move of part of a state, lifted into the whole through an Optic lens, the rest of the state `base`'s. */
export const focus: {
  <S, A>(lens: Optic.Lens<S, A>, base: S): <R>(self: Move<A, R>) => Move<S, R>
  <S, A, R>(self: Move<A, R>, lens: Optic.Lens<S, A>, base: S): Move<S, R>
} = /*#__PURE__*/ dual(
  3,
  <S, A, R>(self: Move<A, R>, lens: Optic.Lens<S, A>, base: S): Move<S, R> =>
    new MoveImpl<S, R>(
      lens.replace(self.from, base),
      Array.map(self.keys, (k): Key<S, R> => ({
        ...k,
        state: lens.replace(k.state, base),
        join: Option.map(k.join, (j) => lifted(j, lens))
      })),
      []
    )
)

/** A track of part of a state, reached by an Optic lens, named for Problems. */
export const track = <S, A>(lens: Optic.Lens<S, A>, name: string): Focus<S> => ({
  name,
  take: (from, into) => lens.replace(lens.get(from), into)
})

/** A layer's move: keys of the whole state, of which only the track's part is taken. */
export const layer = <S, R>(focus: Focus<S>, keys: Array.NonEmptyReadonlyArray<Key<S, R>>): Layer<S, R> => ({
  focus,
  keys
})

/** The natural length of a move's keys up to and including `upTo`, hit-stops counted, in ms. */
export const naturalUpTo = <S, R>(move: Move<S, R>, upTo: number, frame: number): number =>
  Array.reduce(
    Array.take(move.keys, upTo + 1),
    0,
    (sum, k, i) => sum + Duration.toMillis(k.length.natural) + (i < upTo ? k.freeze * frame : 0)
  )
