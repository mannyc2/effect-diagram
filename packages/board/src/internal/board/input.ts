/**
 * The live board's input, one at a time: a press holds a part, a move past the slop starts its drag (`Drag.start` on
 * the board's target, the session in the scope `Live.drag` holds), each move goes to the session and each preview it
 * makes to the state's `interaction`; a release drops it, landing the choice's patch as one change, and a cancel or
 * Escape lands nothing; a press so ended before its drag begins leaves the selection as it was (`pressEnded`). With
 * nothing held, the keys walk the parts that move and Space or Enter picks one up (with Shift, a line by its end
 * `from`, and Shift again, that end held, by its end `to`); held, the arrows move it (`Session.towards`). A change that
 * lands under a drag in hand rebases it, in turn with the inputs. A wheel, a pinch and the keys `+ = - 0` move the
 * board's camera as they move the stage's (`../stage/camera.ts`). A drag says aloud how the part is held, each new
 * place its previews show, and how it ended (`live.ts`'s `say`, `words.ts`).
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Transition from "@effect-diagram/morph/Transition"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as ScopedRef from "effect/ScopedRef"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { cameraAfter, type CameraInput, isZoomKey } from "../stage/camera.ts"
import * as Pointers from "../stage/pointers.ts"
import type { Input, State } from "./boardTypes.ts"
import { land } from "./commit.ts"
import * as Conflict from "./conflict.ts"
import {
  type Dragging,
  dropping,
  emit,
  type Held,
  IDLE,
  type Live,
  type Message,
  middle,
  movable,
  pressed,
  rehover,
  say,
  saySelection,
  set,
  tell
} from "./live.ts"
import { follow, home, landing, moverOf } from "./move.ts"
import { play } from "./play.ts"
import { centred, dragCamera, past, sceneAt, screenAt, viewportOf } from "./space.ts"
import { ended, holding, labelOf } from "./words.ts"

/** A press target's least size in CSS px (WCAG 2.5.8): a press beside a small mark or a line goes to it. */
const PLATE = 24
const DIRS: Partial<Record<string, Scene.Point>> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }
}

type Choice = Diagram.Choice
type Key = Extract<Input, { readonly _tag: "Key" }>
type Pointer = Extract<Input, { readonly _tag: "Down" | "Move" | "Up" | "Cancel" }>

/** The parts in walking order: non-edge parts (nodes, groups, etc.) before edges, by mark `role` (#16). */
const partsOf = (scene: Scene.Scene): Array<string> => {
  const all = Array.filter([...Drag.mainMarks(scene)], ([, m]) => m.role !== "decoration")
  return [
    ...Array.map(Array.filter(all, ([, m]) => m.role !== "edge"), ([p]) => p),
    ...Array.map(Array.filter(all, ([, m]) => m.role === "edge"), ([p]) => p)
  ]
}

/** A drag's target whose renders count among the board's draws (what presses cost, `TestBoard`). */
const counted = <M, E>(live: Live<M, E>, target: Diagram.DragTarget<M>): Diagram.DragTarget<M> => ({
  ...target,
  render: (model, from) => Effect.map(target.render(model, from), (scene) => (live.cost.draws++, scene))
})

/**
 * A preview's words: the label of the move a drop would land, else how the part is held (by its body, or by the end
 * the keys took).
 */
const wordsOf = <M>(h: Held<M>, d: Dragging<M>, preview: Drag.Preview<Choice>) =>
  Option.match(preview.choice, { onNone: () => holding(d.label, h.end), onSome: (choice) => choice.label })

/**
 * A preview shown: the state's interaction, its words said where they are new (the drag's first says how the part is
 * held), and on screen a change of state plays from the scene there, the part held at the pointer throughout; a
 * character's plays as its move (`move.ts`). The drag in hand owns the screen: a change still playing as it begins
 * ends there, its own playing on from the scene on screen to its first preview.
 */
const show = <M, E>(live: Live<M, E>, h: Held<M>, d: Dragging<M>, preview: Drag.Preview<Choice>, initial = false) =>
  Effect.gen(function*() {
    const prev = d.preview
    const branched = !initial && preview.matchId !== prev.matchId
    d.preview = preview
    yield* set(live, { interaction: { _tag: "Dragging", part: h.part, preview } })
    const words = wordsOf(h, d, preview)
    if (words !== d.said) {
      d.said = words
      yield* say(live, words, "drag")
    }
    const motion = Drag.transitions(yield* d.session.spec).branch
    const latest = () => d.preview.scene
    const plain = play(live, latest, { duration: 120, ...motion }, h.part)
    // While a change plays, its next frame shows the part at the pointer.
    if (d.mover !== undefined) yield* follow(live, d.mover, prev, preview, initial, latest, plain)
    else if (branched || (initial && live.play !== undefined)) yield* plain
    else if (live.play === undefined) yield* emit(live, preview.scene)
  })

/** A preview from the session, shown while its drag is the one in hand and it is not the one shown. */
const shown = <M, E>(live: Live<M, E>, h: Held<M>, d: Dragging<M>) => (preview: Drag.Preview<Choice>) =>
  Effect.suspend(
    () => (live.held === h && h.phase === d && preview !== d.preview ? show(live, h, d, preview) : Effect.void)
  )

/**
 * Starts the held part's drag on the scene on screen: its session in a new scope that `Live.drag` holds (closing any
 * before it), the renders drawn in the board's look, its first preview shown, and its previews shown as they come. A
 * press that begins its drag lands there, its selection unsaid: the drag says its own words (`Live.press`).
 */
const begin = <M, E>(live: Live<M, E>, h: Held<M>, s: State<M>) =>
  ScopedRef.set(
    live.drag,
    Effect.gen(function*() {
      live.press = undefined
      const session = yield* Drag.start(counted(live, live.target), {
        state: s.model,
        scene: s.scene,
        part: h.part,
        pointer: h.from,
        camera: h.camera,
        // The press's spec, built to test it, when the scene is still the one pressed.
        spec: h.start === s.scene ? h.spec : undefined
      }).pipe(Effect.provideService(Look.Current, s.look), Effect.provideContext(live.services))
      const d: Dragging<M> = {
        _tag: "Dragging",
        session,
        mover: moverOf(live, live.target, s.model, s.scene),
        preview: yield* session.latest,
        origin: s.model,
        label: labelOf(s.scene, h.part),
        said: undefined
      }
      h.phase = d
      // The drag's actions are made against the state it started on, which holds every change that landed while the
      // part was pressed. One that lands while it starts finds it not yet dragging: the first show's publish asks its
      // rebase (`due`).
      h.baseVersion = s.version
      yield* show(live, h, d, d.preview, true)
      yield* Effect.forkScoped(Stream.runForEach(session.previews, shown(live, h, d)))
      return Option.some(session)
    })
  )

/** The drag in hand let go: its scope closed, the interaction idle. */
const release = <M, E>(live: Live<M, E>) =>
  Effect.andThen(ScopedRef.set(live.drag, Effect.succeedNone), set(live, { interaction: IDLE }))

/** Plays back from what a drag showed to the board's state: a character's way home, else a plain change. */
const back = <M, E>(live: Live<M, E>, d: Dragging<M>, motion: Transition.TransitionOptions | undefined) =>
  d.mover === undefined
    ? play(live, () => SubscriptionRef.getUnsafe(live.ref).scene, motion)
    : home(live, d.mover, d.preview, motion)

/**
 * A drag's end decided: a drop lands the choice's patch as one change (through `accept`, made against the version the
 * drag's actions are made on); a cancel, or a drop on nothing, lands nothing. Its transitions, and whether it landed.
 */
const decided = <M, E>(live: Live<M, E>, h: Held<M>, d: Dragging<M>, how: "drop" | "cancel") =>
  Effect.gen(function*() {
    const motion = Drag.transitions(yield* d.session.spec).drop
    const choice = how === "drop"
      ? yield* d.session.drop
      : yield* Effect.as(d.session.cancel, Option.none<Choice>())
    const plays = d.mover === undefined ? motion : landing(live, d.mover, d.preview, motion)
    const landed = yield* Option.match(choice, {
      onNone: () => Effect.succeed(false),
      onSome: (c) =>
        Effect.map(
          Effect.exit(dropping(live, land(live, "model", c.patch, "user", plays, h.baseVersion))),
          Exit.isSuccess
        )
    })
    return [motion, landed] as const
  })

/**
 * A pointer's press that began no drag, ended. One that lands (its release, or Space or Enter) says the selection it
 * made, from the one before it, `unpin` first letting go the part it pressed, pinned before. One that goes (its cancel,
 * or Escape) puts the selection back as it was before it, unsaid: so a pinch's first finger, whose press the second's
 * cancels, and a touch the page takes for a scroll leave it alone (PINCH_SELECTS). Nothing where the press no longer
 * holds the selection (`Live.press`).
 */
const pressEnded = <M, E>(live: Live<M, E>, pointer: number, how: "lands" | "goes", unpin = false) =>
  Effect.gen(function*() {
    const press = live.press
    if (press === undefined || press.pointer !== pointer) return
    live.press = undefined
    if (how === "goes") return yield* set(live, { selection: press.before }, true)
    if (unpin) yield* set(live, { selection: [] }, true)
    yield* saySelection(live, press.before)
  })

/**
 * Ends the drag (`decided`), the state showing it till its end is settled (`Live.ending`), whatever lands meanwhile: a
 * drop that lands shows it ended in its own commit (`dropping`); one that lands nothing, refused or on nothing, or a
 * cancel, as it ends. Its end is said from what the board landed: dropped, else put back; a switch of ends (`switched`)
 * is a cancel the next pick-up speaks for, its drag closed with the state still holding the line, which the pick-up
 * holds by its other end. A cancel, or a drop on nothing or refused, plays back to the board's state. A pointer's press
 * not yet dragging lands or goes (`pressEnded`).
 */
const end = <M, E>(live: Live<M, E>, h: Held<M>, how: "drop" | "cancel" | "switch") =>
  Effect.gen(function*() {
    live.held = undefined
    const d = h.phase
    if (d._tag !== "Dragging") {
      if (h.source._tag === "Pointer") yield* pressEnded(live, h.source.id, how === "cancel" ? "goes" : "lands")
      return
    }
    live.ending = true
    const over = Effect.suspend(() => {
      live.ending = false
      return how === "switch" ? ScopedRef.set(live.drag, Effect.succeedNone) : release(live)
    })
    const [motion, landed] = yield* Effect.ensuring(decided(live, h, d, how === "drop" ? "drop" : "cancel"), over)
    if (how !== "switch") yield* say(live, ended(d.label, landed), "drag")
    if (!landed) yield* back(live, d, motion)
  })

/** A sample the board makes for the drag in hand (a key's), after every one sent to it, at the time now. */
const made = <M>(h: Held<M>, at: Scene.Point) => Effect.map(Clock.currentTimeMillis, (t) => Drag.sample(at, ++h.seq, t))

/** A sample sent to the drag in hand. */
const moved = <M>(h: Held<M>, d: Dragging<M>, sample: Drag.PointerSample) =>
  Effect.suspend(() => {
    h.seq = Math.max(h.seq, sample.seq)
    return d.session.move(sample)
  })

/** With nothing held, walks the movable parts in order from the selection or from an end (`Shift+Tab` walks back). */
const walkParts = <M, E>(live: Live<M, E>, s: State<M>, keyName: Key["key"], shift: boolean) => {
  const parts = partsOf(s.scene)
  const selected = s.selection[0]
  const from = selected === undefined ? -1 : parts.indexOf(selected)
  const back = keyName === "ArrowUp" || keyName === "ArrowLeft" || keyName === "End" || (keyName === "Tab" && shift)
  const step = back ? -1 : 1
  const on = selected !== undefined && from >= 0 && keyName !== "Home" && keyName !== "End" &&
    movable(live, s, selected)
  let i = on ? from + step : back ? parts.length - 1 : 0
  for (let p = parts[i]; p !== undefined && !movable(live, s, p); p = parts[i]) i += step
  const next = parts[i]
  return next !== undefined && next !== selected ? set(live, { selection: [next] }) : Effect.void
}

/**
 * The end the keys take a line by, nothing held: with Shift, its end `from`, as a press within that end's zone takes it
 * (D7; Shift again takes the other, `switched`); none without Shift, or for a part with no ends, which the keys take at
 * its middle.
 */
const keyedEnd = <S>(
  target: Pick<Drag.Target<S, unknown>, "hasEnds">,
  state: S,
  part: string,
  shift: boolean
): "from" | undefined => shift && target.hasEnds?.(part, state) === true ? "from" : undefined

/** Where the keys press a part: at the end they take it by, else at its middle, as a pointer takes a message's body. */
const keyedAt = (scene: Scene.Scene, part: string, end: "from" | "to" | undefined): Scene.Point | undefined =>
  end === undefined ? middle(scene, part) : Drag.grabPoint(scene, part, { _tag: "End", end })

/**
 * The drag the keys start on `part` pressed at `at`: by its middle, where a move there changes the model; by a line's
 * end, wherever the line moves, that end's own moves or none, as a press in the end's zone takes it (so the keys reach
 * the other end from it, `switched`).
 */
const keyedSpec = <M, E>(
  live: Live<M, E>,
  s: State<M>,
  part: string,
  at: Scene.Point,
  end: "from" | "to" | undefined
) =>
  end === undefined
    ? pressed(live, s, part, at)?.spec
    : movable(live, s, part)
    ? live.target.specAt(s.model, s.scene, part, at)
    : undefined

/**
 * `part` picked up by the keys where they press it (`keyedAt`: at a line's `end` they take it by, else at its middle),
 * its drag started at once.
 */
const pickUp = <M, E>(live: Live<M, E>, s: State<M>, part: string | undefined, end: "from" | "to" | undefined) =>
  Effect.gen(function*() {
    const at = part === undefined ? undefined : keyedAt(s.scene, part, end)
    const spec = part === undefined || at === undefined ? undefined : keyedSpec(live, s, part, at, end)
    if (part === undefined || at === undefined || spec === undefined) return
    const camera = live.dragCamera(s.camera, s.scene)
    const from = Drag.sample(screenAt(camera, at), 0, yield* Clock.currentTimeMillis)
    const held: Held<M> = {
      part,
      source: { _tag: "Keyboard" },
      end,
      from,
      camera,
      start: s.scene,
      baseVersion: s.version,
      rebasing: false,
      seq: from.seq,
      spec,
      was: false,
      phase: { _tag: "Pressed" }
    }
    live.held = held
    yield* begin(live, held, s)
  })

/**
 * Space or Enter with nothing held: the selected part picked up, a line by its end `from` with Shift (`keyedEnd`).
 */
const picked = <M, E>(live: Live<M, E>, s: State<M>, shift: boolean) => {
  const part = s.selection[0]
  return pickUp(live, s, part, part === undefined ? undefined : keyedEnd(live.target, s.model, part, shift))
}

/**
 * Shift with Space or Enter, a line held by an end the keys took: that end let go, landing nothing and saying nothing,
 * and the line picked up by its other end in its place (D7: the keys reach both ends, as a press in either's zone
 * does), the state going straight from the one hold to the other; idle where the other end can't be taken.
 */
const switched = <M, E>(live: Live<M, E>, h: Held<M>, by: "from" | "to") =>
  Effect.ensuring(
    Effect.andThen(
      end(live, h, "switch"),
      Effect.flatMap(SubscriptionRef.get(live.ref), (s) => pickUp(live, s, h.part, by === "from" ? "to" : "from"))
    ),
    Effect.suspend(() => (live.held === undefined ? release(live) : Effect.void))
  )

/** An arrow with a part held: the drag moved to the nearest target that way (`Session.towards`), in the view's px. */
const nudge = <M>(h: Held<M>, input: Key) =>
  Effect.gen(function*() {
    const dir = DIRS[input.key]
    const d = h.phase
    if (d._tag !== "Dragging" || dir === undefined) return
    const to = d.session.towards(screenAt(h.camera, d.preview.pointer), dir, input.shift === true)
    if (Option.isSome(to)) yield* moved(h, d, yield* made(h, to.value))
  })

/**
 * A camera input: the board's camera moved as the stage's is (`cameraAfter`), read with its point at the view's
 * `(0, 0)` and centred again, then shown, the hover read again under the mouse's last point through it (`rehover`), in
 * the state that shows the camera: the mouse stays where it is on the screen as the board moves under it, so the hover
 * is the part now under it. A pinch's fingers and a key are not the mouse; a wheel's point is (`handle`). The browser's
 * `pointerover`, which the gesture mount does not hear, plays no part. With a part in hand the camera holds still: the
 * drag keeps its press's camera.
 */
const look = <M, E>(live: Live<M, E>, s: State<M>, input: CameraInput) =>
  Effect.gen(function*() {
    if (live.held !== undefined) return
    const at = dragCamera(yield* SubscriptionRef.get(live.camera), s.scene)
    const next = cameraAfter(at, input, viewportOf(s.scene), live.options.camera)
    if (next !== at) yield* rehover(live, centred(next, s.scene))
  })

const key = <M, E>(live: Live<M, E>, input: Key, s: State<M>) => {
  const h = live.held
  if (isZoomKey(input.key)) return look(live, s, { _tag: "Key", key: input.key })
  if (input.key === "Escape") return h === undefined ? set(live, { selection: [] }) : end(live, h, "cancel")
  if (input.key === "Space" || input.key === "Enter") {
    if (h === undefined) return picked(live, s, input.shift === true)
    return input.shift === true && h.end !== undefined ? switched(live, h, h.end) : end(live, h, "drop")
  }
  // Home, End and Tab do nothing while a part is held.
  return h === undefined ? walkParts(live, s, input.key, input.shift === true) : nudge(h, input)
}

/** The hover at a scene point: the part under it, or none, shown and told (`Hovered`) where the state shows another. */
const hover = <M, E>(live: Live<M, E>, s: State<M>, at?: Scene.Point) => {
  const part = at === undefined ? undefined : Option.getOrUndefined(Scene.hit(s.scene, at))?.part
  const current = s.interaction._tag === "Hover" ? s.interaction.part : undefined
  if (part === current) return Effect.void
  return Effect.andThen(
    set(live, { interaction: part === undefined ? IDLE : { _tag: "Hover", part } }),
    tell(live, { _tag: "Hovered", part: Option.fromUndefinedOr(part) })
  )
}

/**
 * A press: the part under it held where it moves, and the selection it makes shown at once, said once the press lands
 * (`pressEnded`, `Live.press`).
 */
const pointerDown = <M, E>(live: Live<M, E>, s: State<M>, input: Pointer) => {
  const camera = live.dragCamera(s.camera, s.scene)
  const at = sceneAt(camera, input.sample.at)
  const part = pressedAt(s.scene, at)
  const found = part === undefined ? undefined : pressed(live, s, part, at)
  const was = part !== undefined && s.selection.length === 1 && s.selection[0] === part
  live.press = { pointer: input.pointer, before: s.selection }
  if (part === undefined || found === undefined) {
    // A part that does not move is pinned by a press where the page allows it, and let go by the next.
    return set(live, { selection: live.options.pin === true && part !== undefined && !was ? [part] : [] }, true)
  }
  live.cost.reached = found.reached
  live.held = {
    part,
    source: { _tag: "Pointer", id: input.pointer },
    from: input.sample,
    camera,
    start: s.scene,
    baseVersion: s.version,
    rebasing: false,
    seq: input.sample.seq,
    spec: found.spec,
    was,
    phase: { _tag: "Pressed" }
  }
  return set(live, { selection: [part] }, true)
}

const ownsPointer = <M>(h: Held<M> | undefined, pointer: number): h is Held<M> =>
  h !== undefined && h.source._tag === "Pointer" && h.source.id === pointer

/** A pointer's move: its drag's, where it holds one; with nothing held, the hover where it is the mouse's (`track`). */
const pointerMove = <M, E>(live: Live<M, E>, s: State<M>, input: Pointer, mouse: boolean) =>
  Effect.gen(function*() {
    const h = live.held
    if (h === undefined && mouse) {
      return yield* hover(live, s, sceneAt(live.dragCamera(s.camera, s.scene), input.sample.at))
    }
    if (!ownsPointer(h, input.pointer)) return
    if (h.phase._tag === "Pressed" && past(input.sample.at, h.from.at)) yield* begin(live, h, s)
    if (h.phase._tag === "Dragging") yield* moved(h, h.phase, input.sample)
  })

/** The changes landed since `version`, oldest first; none where the board no longer keeps them all. */
const landedSince = <M, E>(live: Live<M, E>, version: number) => {
  const later = Array.filter(live.landed.value, (l) => l.version > version)
  return later.length < live.doc.value.version - version ? undefined : later
}

/**
 * A rebase the mailbox reads: the drag in hand, made against an older version, goes on from the document now as
 * `Conflict.decide` says (`Session.rebase`), its actions made against the new version; an `Abort` ends it, nothing
 * landed, and says the part put back. A new look, or changes the board no longer keeps, end it too: its renders draw
 * in its press's look. The sink in effect, read once for the rebase, is told of the decision (`board/conflict`).
 */
const rebase = <M, E>(live: Live<M, E>) =>
  Effect.gen(function*() {
    const h = live.held
    if (h === undefined) return
    h.rebasing = false
    const d = h.phase
    const [doc, drawn] = [live.doc.value, live.drawn.value]
    if (d._tag !== "Dragging" || h.baseVersion === doc.version) return
    const landed = landedSince(live, h.baseVersion)
    const motion = Drag.transitions(yield* d.session.spec).drop
    const kept = landed !== undefined && Array.every(landed, (l) => l.target === "model")
    const decide = Conflict.decider(
      { diagram: live.diagram, part: h.part, origin: d.origin, edits: landed ?? [], after: doc.model },
      live.decide,
      yield* Observe.bound(Observe.WIDE)
    )
    const rebased = kept ? yield* d.session.rebase(doc.model, drawn.scene, { decide }) : undefined
    if (rebased === undefined || rebased.decision._tag === "Abort") {
      live.held = undefined
      if (rebased === undefined) yield* Effect.ignore(d.session.cancel)
      yield* release(live)
      yield* say(live, ended(d.label, false), "drag")
      return yield* back(live, d, motion)
    }
    h.baseVersion = doc.version
    d.origin = doc.model
    d.mover = moverOf(live, live.target, doc.model, drawn.scene)
  })

/**
 * A pointer's input, its pointer followed first (`Pointers.track`): a press holds a part, a move past the slop starts
 * its drag, a release drops it. With nothing held, the mouse's cancel (it left the box) lets the hover go; another
 * pointer's is its own, as a finger's as it leaves the screen.
 */
const pointed = <M, E>(live: Live<M, E>, s: State<M>, input: Pointer) =>
  Effect.gen(function*() {
    const h = live.held
    const mouse = Pointers.track(live.pointers, input)
    switch (input._tag) {
      case "Down":
        return h === undefined ? yield* pointerDown(live, s, input) : undefined
      case "Move":
        return yield* pointerMove(live, s, input, mouse)
      case "Up":
        if (!ownsPointer(h, input.pointer)) return yield* pressEnded(live, input.pointer, "lands")
        if (h.phase._tag === "Dragging") return yield* end(live, h, "drop")
        live.held = undefined
        return yield* pressEnded(live, input.pointer, "lands", live.options.pin === true && h.was)
      case "Cancel":
        if (ownsPointer(h, input.pointer)) return yield* end(live, h, "cancel")
        yield* pressEnded(live, input.pointer, "goes")
        if (h === undefined && mouse) yield* hover(live, s)
    }
  })

/** One message, in order: a pointer's (`pointed`), a key's, a camera's input, or a rebase of the drag in hand. */
export const handle = <M, E>(live: Live<M, E>, input: Message) =>
  Effect.gen(function*() {
    const s = yield* SubscriptionRef.get(live.ref)
    switch (input._tag) {
      case "Key":
        return yield* key(live, input, s)
      case "Rebase":
        return yield* rebase(live)
      case "Wheel":
        Pointers.wheel(live.pointers, input.at)
        return yield* look(live, s, input)
      case "Pinch":
        return yield* look(live, s, input)
      default:
        return yield* pointed(live, s, input)
    }
  })

/**
 * The board's own handling of a message (`handle`), a defect in it ending that message alone, as a stage's does: the
 * page's code it runs may throw (a type's or a page's drags, asked for a press's). Logged with its cause, since no
 * caller waits on an input; the board goes on with the next. An interrupt is the board's scope closing, and goes on.
 */
const alone = <M, E>(live: Live<M, E>, message: Message): Effect.Effect<void> =>
  Effect.catchCauseIf(
    handle(live, message),
    Cause.hasDies,
    (cause) => Effect.logError("A board's input died as it was handled: the board goes on with the next", cause)
  )

/**
 * One message, in order: an input steps every tool (`Options.tools`) with it, in the order given, then the board
 * handles it (`alone`); a rebase is the board's alone. A tool that throws fails that input alone, as a stage's does:
 * the board leaves the input unhandled, the tools as they stood, and goes on with the next. No caller waits on an
 * input (`Board.input` answers once it is offered), so the defect is logged with its cause.
 */
export const stepped = <M, E>(live: Live<M, E>, message: Message): Effect.Effect<void> =>
  message._tag === "Rebase"
    ? alone(live, message)
    : Effect.matchCauseEffect(Effect.sync(() => Array.map(live.tools, (t) => t.step(message))), {
      onFailure: (cause) => Effect.logError("A board's tool threw: its input is left unhandled", cause),
      onSuccess: (tools) =>
        Effect.suspend(() => {
          live.tools = tools
          return alone(live, message)
        })
    })

/** A press's part: the mark under it, else the nearest whose 24 px press plate holds the point. */
export const pressedAt = (scene: Scene.Scene, at: Scene.Point): string | undefined => {
  const under = Option.getOrUndefined(Scene.hit(scene, at))?.part
  if (under !== undefined) return under
  const r = PLATE / 2 / (scene.fit.scale || 1)
  for (const { mark } of Scene.near(scene, at, r)) {
    if (mark.part === undefined || mark.role === "decoration") continue
    const b = Scene.bounds([mark])
    if (
      (Math.abs(at.x - b.x - b.width / 2) <= Math.max(b.width / 2, r) &&
        Math.abs(at.y - b.y - b.height / 2) <= Math.max(b.height / 2, r)) ||
      (mark._tag === "Path" && Array.every(mark.outline.contours, (c) => !c.closed))
    ) return mark.part
  }
  return undefined
}
