/**
 * A slider: one knob on a track, the state its value. The fixture the drag's session tests drive (the tests beside it),
 * and m2-feel's laws may: a scene built by hand, the knob one 10 × 10 box keyed `knob` centred at (value, 50) on a
 * 300 × 100 track, all of it drawn `scale` times as large (1 unless given), so where each state's target sits is known
 * without the engine. Two drags: `stops`, the nearest of a few states, each guessed exactly where its knob is drawn;
 * and `continuous`, a `vary` of the value whose point is guessed exactly too. Its states are keyed by value
 * (`value=150`), so a preview's `matchId` says which stop shows. `tagged` is the slider with a second mark beside the
 * knob, a tag no drag moves and an edit from elsewhere may: what a rebase's reflow eases.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"

/** The slider's state: where its knob is. */
export interface Slider {
  readonly value: number
}

/** The knob's part key: the part every drag here holds. */
export const KNOB = "knob"

/** The stops `stops` drags between unless given others. */
export const STOPS: ReadonlyArray<number> = [50, 150, 250]

/** Where the knob's centre is drawn at `value`, in the scene's space. */
export const knobAt = (value: number, scale = 1): Scene.Point => ({ x: value * scale, y: 50 * scale })

/** The slider drawn at `value`: the knob a 10 × 10 box centred on `knobAt(value)`, on a 300 × 100 track. */
export const sceneAt = (value: number, scale = 1): Scene.Scene => ({
  ...Scene.empty(300 * scale, 100 * scale),
  marks: [{
    _tag: "Rect",
    id: KNOB,
    role: "node",
    part: KNOB,
    x: (value - 5) * scale,
    y: 45 * scale,
    width: 10 * scale,
    height: 10 * scale
  }]
})

/** A state's key, which a preview's `matchId` carries: its value. */
export const keyOf = (s: Slider): string => `value=${s.value}`

/** A drag between stops: the nearest of them, each state guessed where its knob is drawn. */
export const stops = (values: ReadonlyArray<number> = STOPS, scale = 1): Drag.Spec<Slider> =>
  Drag.closest(Array.map(values, (value) => Drag.state<Slider>({ value }, { guess: knobAt(value, scale) })))

/** A drag of the value itself from `from`: a `vary` whose knob is guessed exactly, kept on the track (0 to 300). */
export const continuous = (from: Slider, scale = 1): Drag.Spec<Slider> =>
  Drag.vary<Slider>({
    params: [from.value],
    action: ([value = 0]) => ({ value }),
    guess: ([value = 0]) => knobAt(value, scale),
    constraints: [([value = 0]) => -value, ([value = 0]) => value - 300]
  })

/** How a slider is made: its drag (by state and scene), and where given, its scale, its drawing and its `apply`. */
export interface Options<R, E> {
  readonly spec: (state: Slider, scene: Scene.Scene) => Drag.Spec<Slider>
  readonly scale?: number | undefined
  /** The drawing of a state; `sceneAt` unless given, which a test wraps to hold a render back or see what it drew from. */
  readonly render?: ((state: Slider, from: Scene.Scene) => Effect.Effect<Scene.Scene, E, R>) | undefined
  readonly apply?: ((state: Slider, action: Slider) => Option.Option<Slider>) | undefined
}

/** The slider as a drag target: each state drawn by `sceneAt` unless `render` draws it, and keyed by its value. */
export const slider = <R = never, E = never>(options: Options<R, E>): Drag.Target<Slider, Slider, R, E> => {
  const scale = options.scale ?? 1
  return Drag.target<Slider, R, E>({
    render: options.render ?? ((state) => Effect.succeed(sceneAt(state.value, scale))),
    specAt: options.spec,
    apply: options.apply,
    keyOf
  })
}

/** A pointer sample at (x, y) screen px, the `seq`-th, `t` ms in (16 ms a sample unless given). */
export const sample = (x: number, seq: number, y = 50, t = 16 * seq): Drag.PointerSample =>
  Drag.sample({ x, y }, seq, t)

/** Moves the pointer along `xs` (screen px, on the line `y`) from the `seq`-th sample, each answered and drawn. */
export const along = <S, A>(s: Drag.Session<S, A>, xs: ReadonlyArray<number>, seq: number, y = 50) =>
  Effect.forEach(xs, (x, i) => Effect.andThen(s.move(sample(x, seq + i, y)), s.awaitSettled), {
    concurrency: 1,
    discard: true
  })

/** The preview answering the `seq`-th sample, at (x, y) screen px, 16 ms a sample, once the drag has settled. */
export const moveTo = <S, A>(s: Drag.Session<S, A>, x: number, y: number, seq: number) =>
  Effect.gen(function*() {
    yield* s.move(Drag.sample({ x, y }, seq, 16 * seq))
    yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
    yield* s.awaitSettled
    return yield* s.latest
  })

/** A mark's own box on a preview, by id (its groups' maps not applied); none when the preview draws no such mark. */
export const boxOf = <A>(p: Drag.Preview<A>, id: string): Scene.Box | undefined =>
  Option.getOrUndefined(Option.map(Array.findFirst(p.scene.marks, (m) => m.id === id), (m) => Scene.bounds([m])))

/**
 * The pointer rests at `x`: `n` samples there from the `seq`-th, 16 ms apart, each answered. Eight (128 ms) rest past
 * `admitMs` (120), so a render that landed under the pointer has faded all the way in.
 */
export const restAt = <S, A>(s: Drag.Session<S, A>, x: number, seq: number, n = 8) =>
  Effect.forEach(
    Array.range(seq, seq + n - 1),
    (k) => Effect.andThen(s.move(sample(x, k)), Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= k))),
    { concurrency: 1, discard: true }
  )

/** A press on the knob's centre with the slider at `value`, the pointer's first sample at `(x, y)` screen px. */
export const pressAt = (
  value: number,
  options?: { readonly scale?: number | undefined; readonly at?: Scene.Point | undefined }
): Drag.StartOptions<Slider> => {
  const scale = options?.scale ?? 1
  const at = options?.at ?? knobAt(value, scale)
  return { state: { value }, scene: sceneAt(value, scale), part: KNOB, pointer: Drag.sample(at, 0, 0) }
}

/** What a test reads off a preview: its stamps, and the values it chooses and shows. */
export const stampOf = (p: Drag.Preview<Slider>) => ({
  pointerSeq: p.pointerSeq,
  epoch: p.epoch,
  matchId: p.matchId,
  choice: Option.getOrUndefined(p.choice)?.value,
  shown: Option.getOrUndefined(p.shown)?.value
})

/** The tag's part key: a mark beside the knob that no drag here holds, which an edit from elsewhere may move. */
export const TAG = "tag"

/** A slider with a tag: the knob where its value is, and a tag the drag leaves where it is. */
export interface Tagged extends Slider {
  readonly tag: number
}

/** The tagged slider drawn: the slider at its value, and the tag a 10 × 10 box keyed `tag` centred on (tag, 20). */
export const taggedAt = (state: Tagged): Scene.Scene => {
  const slider = sceneAt(state.value)
  const tag: Scene.Mark = {
    _tag: "Rect",
    id: TAG,
    role: "node",
    part: TAG,
    x: state.tag - 5,
    y: 15,
    width: 10,
    height: 10
  }
  return { ...slider, marks: [...slider.marks, tag] }
}

/** The tagged slider as a drag target: between `STOPS`, the tag kept; drawn by `taggedAt` unless `render` draws it. */
export const tagged = <R = never, E = never>(options: {
  readonly render?: ((state: Tagged, from: Scene.Scene) => Effect.Effect<Scene.Scene, E, R>) | undefined
}): Drag.Target<Tagged, Tagged, R, E> =>
  Drag.target<Tagged, R, E>({
    render: options.render ?? ((state) => Effect.succeed(taggedAt(state))),
    specAt: (state) =>
      Drag.closest(
        Array.map(STOPS, (value) => Drag.state<Tagged>({ value, tag: state.tag }, { guess: knobAt(value) }))
      ),
    keyOf
  })
