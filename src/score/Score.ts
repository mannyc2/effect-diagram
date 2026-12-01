/**
 * A score: a diagram's model, and the cues that change it, light it and aim at it in time, read as Effect's Cron is
 * read. A score is data, and what it says at a time is a getter's answer: none reads a clock.
 *
 * @since 0.1.0
 */
import { Function, JsonPatch, JsonPointer, Match, Number as Num, Option, Predicate, Result, Schema } from "effect"
import * as Type from "../draw/Type.ts"
import type * as Perform from "../drag/Perform.ts"
import { json, problem, resolveAnchor } from "../internal/score/Anchors.ts"
import * as Between from "../internal/score/Between.ts"
import { find, toPredicate } from "../internal/model/Picks.ts"
import * as Camera from "../internal/score/Camera.ts"
import * as Moves from "../internal/score/Moves.ts"
import * as Channel from "../model/Channel.ts"
import * as Mark from "../model/Mark.ts"
import type { Box, Picture } from "../model/Mark.ts"
import * as Part from "../model/Part.ts"
import * as Problem from "../model/Problem.ts"
import * as Rule from "../model/Rule.ts"
import * as Selector from "../model/Selector.ts"
import * as Motion from "../picture/Motion.ts"
import * as Paint from "../picture/Paint.ts"
import * as PictureOps from "../picture/Picture.ts"
import * as View from "../picture/View.ts"
import * as Cue from "./Cue.ts"

/**
 * A score: the type it draws, by its name, the model it starts from, its cues, the words of the script they're
 * anchored on, how long it is, where it is longer than its last change, the poses its Pose cues name, the looks its
 * Restyle cues name, the look it starts in, and the camera set-ups its Cut cues name.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Score<Model = unknown> = Readonly<{
  type: string
  model: Model
  cues: ReadonlyArray<Cue.Cue>
  words?: Cue.Words | undefined
  duration?: number | undefined
  poses?: Readonly<Record<string, Pose>> | undefined
  looks?: Readonly<Record<string, Look>> | undefined
  look?: string | undefined
  setups?: Readonly<Record<string, Setup>> | undefined
}>

/**
 * A pose a score names: edits to the model on one layer, such as a face or the hands, `all` where it gives none. A
 * Pose cue puts it on, in place of the pose before it on its layer, and leaves the other layers as they are.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Pose = Schema.Struct({
  layer: Schema.optional(Schema.String.annotate({ description: "The layer the pose is on; all where none is given" })),
  patch: Schema.Array(Problem.Edit).annotate({ description: "The edits the pose makes to the model, as JSON Patch operations" })
}).annotate({ title: "Pose", description: "Edits to the model on one layer, which a Pose cue puts on by name" })

/**
 * A pose a score names.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Pose = typeof Pose.Type

/**
 * A look a score names: rules, each later one winning channel by channel, and the selections their `when` names. A
 * Restyle cue paints the drawing in it, by its rules' paint channels alone, so it lays nothing out.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Look = Schema.Struct({
  rules: Schema.Array(Rule.Rule).annotate({ description: "Rules, each later one winning channel by channel; their paint channels alone are read" }),
  selections: Schema.optional(Rule.Selections.annotate({ description: "Selections by name, which a rule's when names" }))
}).annotate({ title: "Look", description: "Rules that paint the drawing, which a Restyle cue puts on by name" })

/**
 * A look a score names.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Look = typeof Look.Type

/**
 * A camera set-up a score names once: its kind, full, the whole drawing; close on its subject; a push, which moves in
 * on its subject from a view a quarter wider over the span until the camera next changes; or hand-held, which drifts
 * round its framing; its subject, the parts it frames, by selector, the whole drawing where it gives none; and the
 * room round them. A Cut cue cuts to it by name.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Setup = Schema.Struct({
  kind: Schema.Literals(["full", "close", "push", "hand-held"]).annotate({ description: "How the camera frames it: the whole drawing, close on its subject, pushing in on it, or held by hand" }),
  on: Schema.optional(Selector.Selector.annotate({ description: "Its subject, the parts it frames; the whole drawing where none is given" })),
  pad: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "The room round its subject, in pixels" }))
}).annotate({ title: "Setup", description: "A view of the drawing a score names once, which a Cut cue cuts to by name" })

/**
 * A camera set-up a score names.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Setup = typeof Setup.Type

const fields = {
  type: Schema.String.annotate({ description: "The name of the type of diagram the score draws, such as flowchart" }),
  cues: Schema.Array(Cue.Cue),
  words: Schema.optional(Cue.Words),
  duration: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "How long the score is, in milliseconds, where it is longer than its last change" })),
  poses: Schema.optional(Schema.Record(Schema.String, Pose).annotate({ description: "The poses the score's Pose cues name, each by its name" })),
  looks: Schema.optional(Schema.Record(Schema.String, Look).annotate({ description: "The looks the score's Restyle cues name, each by its name" })),
  look: Schema.optional(Schema.String.annotate({ description: "The name of the look the score starts in" })),
  setups: Schema.optional(Schema.Record(Schema.String, Setup).annotate({ description: "The camera set-ups the score's Cut cues name, each by its name" }))
}

/**
 * The Schema of a score of a type, with its model as the type's Model Schema has it: what an agent writes a score of
 * that type to.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const schemaOf = <Model extends Schema.Top>(model: Model) =>
  Schema.Struct({ type: fields.type, model, cues: fields.cues, words: fields.words, duration: fields.duration, poses: fields.poses, looks: fields.looks, look: fields.look, setups: fields.setups }).annotate({
    title: "Score",
    description: "A diagram's model and the cues that change it, light it and aim at it in time"
  })

/**
 * The Schema of a score of any type, its model whatever JSON it is: a type's own Model reads it when the score is
 * resolved.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Score = schemaOf(Schema.Unknown)

/**
 * A score of a type's model, with the cues given, and the words, the length, the poses, the looks, the look it starts
 * in and the camera set-ups where they are given.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const make = <Model>(
  type: string,
  model: Model,
  cues: ReadonlyArray<Cue.Cue> = [],
  options: Readonly<{
    words?: Cue.Words | undefined
    duration?: number | undefined
    poses?: Readonly<Record<string, Pose>> | undefined
    looks?: Readonly<Record<string, Look>> | undefined
    look?: string | undefined
    setups?: Readonly<Record<string, Setup>> | undefined
  }> = {}
): Score<Model> => ({
  type,
  model,
  cues,
  ...(options.words === undefined ? {} : { words: options.words }),
  ...(options.duration === undefined ? {} : { duration: options.duration }),
  ...(options.poses === undefined ? {} : { poses: options.poses }),
  ...(options.looks === undefined ? {} : { looks: options.looks }),
  ...(options.look === undefined ? {} : { look: options.look }),
  ...(options.setups === undefined ? {} : { setups: options.setups })
})

/** Whether a call's first value is a score, so the call is data-first: a cue is never one. */
const isScore = (value: unknown): value is Score => Predicate.hasProperty(value, "cues")

/**
 * The score with a cue added after its own. Data-first or in a pipe.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const cue: {
  (cue: Cue.Cue): <Model>(score: Score<Model>) => Score<Model>
  <Model>(score: Score<Model>, cue: Cue.Cue): Score<Model>
} = /* @__PURE__ */ Function.dual((args) => isScore(args[0]), <Model>(score: Score<Model>, cue: Cue.Cue): Score<Model> => ({ ...score, cues: [...score.cues, cue] }))

// ---------------------------------------------------------------------------------------------- resolved

/**
 * How near a time is to a point of a timeline, in milliseconds, to be on it. Effect's TestClock keeps whole
 * nanoseconds, and a frame's time is a sum of thirds, so a time this near a change's start or end is that point.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const TIE = 0.5

/**
 * What a score shows between changes: the model, its drawing, the step lit and the mark pinned, what the camera aims
 * at, with the room round it, each null where nothing is, the pose on each layer, with the edits that put back what
 * it changed, the look it is painted in, null for the drawing's own paint, how each mark the look's rules move moves,
 * by its id, and the camera set-up the camera is in, null where a Camera or a Follow aims it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Moment<Model = unknown> = Readonly<{
  model: Model
  picture: Picture
  step: number | null
  pin: string | null
  camera: Selector.Selector | null
  pad: number
  poses: Readonly<Record<string, Readonly<{ name: string; back: ReadonlyArray<Problem.Edit> }>>>
  look: string | null
  moves: Readonly<Record<string, NonNullable<Channel.Motion["move"]>>>
  setup: string | null
}>

/**
 * One cue resolved: the cue, its place in the score's cues, what it changes, when it starts and ends, in milliseconds
 * from the score's start, and the moments before and after it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Change<Model = unknown> = Readonly<{
  cue: Cue.Cue
  index: number
  channel: Cue.Channel
  start: number
  end: number
  before: Moment<Model>
  after: Moment<Model>
  /** A Drag's drawing at each step of the reader's drag performed, the press's first. */
  previews?: ReadonlyArray<Picture> | undefined
}>

/**
 * A score resolved on its type: every change in the order it starts, the moment before the first, how long the score
 * is, its points (its start and end and each change's), and every problem its cues have. A change whose cue has a
 * problem is left out, so the moments go on from the one before it. With them, what reads a state of its type, any
 * value, held to the type's Model: its drawing, in the score's look of the name given where one is, its steps and its
 * parts, each none where the state isn't a model.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Timeline<Model = unknown> = Readonly<{
  score: Score<Model>
  first: Moment<Model>
  changes: ReadonlyArray<Change<Model>>
  duration: number
  points: ReadonlyArray<number>
  problems: ReadonlyArray<Problem.Problem>
  drawn: (state: unknown, look?: string | null) => Picture | undefined
  steps: (state: unknown) => ReadonlyArray<Type.Step>
  parts: (state: unknown) => ReadonlyArray<Part.Instance>
}>

/**
 * What performs a Drag cue's drag of a part to the choice its label names, drawn as the score draws: effect-diagram/
 * drag's `Drag.performer(Drag.of(module))`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Performer<Model> = (state: Model, part: string, to: string, draw: (state: Model) => Picture) => Result.Result<Perform.Performed<Model>, Perform.Missed>

/**
 * How a score is resolved: the room a still has, as `Type.still` takes it, or a drawing of the model's own, such as a
 * figure's with a look; and what performs a Drag cue's drag. A page that plays no drag loads none of the drag's code.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Options<Model> = Type.At & Readonly<{ draw?: ((model: Model) => Picture) | undefined; drag?: Performer<Model> | undefined }>

/** The parts of each Model's Schema marked as its steps, read once. */
const walkedParts = new WeakMap<Schema.Top, ReadonlySet<string>>()

/**
 * The model's steps, in the order a reader walks them: the type's own where it has them, as the flowchart's and the
 * swimlane's, else each instance of the part its Schema marks `Part.named(name, { steps: true })`, a step each, in
 * the order the model writes them, as a sequence's messages or a pie's slices. None where the type has neither.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const steps = <Model>(module: Type.Module<Model>, model: Model): ReadonlyArray<Type.Step> => {
  if (module.type.steps !== undefined) return module.type.steps(model)
  const walked = walkedParts.get(module.Model) ?? new Set(Object.values(Part.fromSchema(module.Model)).filter((part) => part.steps === true).map((part) => part.name))
  walkedParts.set(module.Model, walked)
  return walked.size === 0 ? [] : Part.instances(module.Model, model).filter((instance) => walked.has(instance.part)).map((instance) => [instance.of])
}

/** A model a cue's patch makes, held to its type's Model and check, or none where it isn't, its problem added. */
const patcher = <Model>(module: Type.Module<Model>, fits: (value: unknown) => value is Model, problems: Array<Problem.Problem>) => (model: Model, patch: ReadonlyArray<Problem.Edit>, index: number, where: string): Model | undefined => {
  const out = Result.try(() => JsonPatch.apply(patch, json(model)))
  if (Result.isFailure(out)) {
    problems.push(problem("cue-patch", where, `Cue ${index}'s patch names a place the model doesn't have.`, "Each edit's path is a JSON pointer into the model before it.", "Point each edit at a place the model has, or add it first."))
    return undefined
  }
  const state = out.success
  if (!fits(state)) {
    problems.push(problem("cue-state", where, `Cue ${index} leaves a model a ${module.type.name}'s Schema refuses.`, "Each moment of a score is a diagram its type draws.", `Edit the model to one a ${module.type.name}'s Schema holds.`))
    return undefined
  }
  const [wrong] = module.type.check(state).filter((each) => each.severity === "error")
  if (wrong !== undefined) {
    problems.push(problem("cue-state", where, `Cue ${index} leaves a model its type refuses: ${wrong.what}`, "Each moment of a score is a diagram its type draws.", wrong.fix))
    return undefined
  }
  return state
}

/** Each model drawn as a look paints it: drawn once and kept, so a change of look lays nothing out, then painted by
 * the look's rules, their paint channels alone, over its parts, with how each mark they move moves; as drawn, with no
 * move, where the look is null or not the score's. */
const lookedBy = <Model>(module: Type.Module<Model>, looks: Readonly<Record<string, Look>>, draw: (model: Model) => Picture) => {
  const held = new Map(Object.entries(looks).map(([name, look]) => [name, Object.fromEntries(Object.entries(look.selections ?? {}).map(([key, selection]) => [key, toPredicate(selection.select)]))]))
  const bare = new WeakMap<object, Picture>()
  return (model: Model, look: string | null): Pick<Moment<Model>, "picture" | "moves"> => {
    const key = Predicate.isObject(model) ? model : undefined
    const drawn = (key === undefined ? undefined : bare.get(key)) ?? draw(model)
    if (key !== undefined) bare.set(key, drawn)
    const named = look === null ? undefined : looks[look]
    if (named === undefined) return { picture: drawn, moves: {} }
    const resolved = Rule.resolve(named.rules, Part.instances(module.Model, model), held.get(look ?? "") ?? {})
    const owner = find(resolved.instances)
    const places = new Map(resolved.instances.map((instance, at) => [instance, at]))
    const moves = drawn.marks.flatMap((mark) => {
      const instance = owner(mark.of)
      const move = instance === undefined ? undefined : resolved.motion[places.get(instance) ?? -1]?.move
      return move === undefined ? [] : [[mark.id, move] as const]
    })
    return { picture: Paint.apply(drawn, resolved), moves: Object.fromEntries(moves) }
  }
}

/** A look or a set-up named where the score has none of that name, at its path, with the closest name as its fix. */
const noneNamed = (code: string, path: string, what: string, name: string, named: Readonly<Record<string, unknown>>, of: "look" | "set-up"): Problem.Problem => {
  const names = Object.keys(named)
  const near = Option.getOrUndefined(Problem.closest(name, names))
  return problem(code, path, what, `A ${of} is named in the score's ${of}s.`, names.length === 0 ? `Name the ${of} in the score's ${of}s first.` : `Name a ${of} the score has: ${Problem.quoted(names)}.`, near === undefined ? undefined : { op: "replace", path, value: near })
}

/** Where a camera cue aims: a Camera's parts and room, a Follow's parts in the room it had, or a Cut's set-up's, its
 * subject or the whole drawing; none where a Cut names a set-up the score doesn't. */
const aimOf = (cue: Extract<Cue.Cue, { _tag: "Camera" | "Follow" | "Cut" }>, now: Moment, setups: Readonly<Record<string, Setup>>): Pick<Moment, "camera" | "pad" | "setup"> | undefined =>
  Match.valueTags(cue, {
    Camera: ({ on, pad }) => ({ camera: on, pad: pad ?? 16, setup: null }),
    Follow: ({ on }) => ({ camera: on, pad: now.pad, setup: null }),
    Cut: ({ setup: name }) => {
      const setup = setups[name]
      return setup === undefined ? undefined : { camera: setup.kind === "full" ? null : setup.on ?? null, pad: setup.pad ?? 16, setup: name }
    }
  })

/** What the score's looks get wrong: a look it starts in that it doesn't name, and each rule's channels that a
 * Restyle leaves out, which lay out or bring a part in or take it out. */
const lookProblems = (score: Score, looks: Readonly<Record<string, Look>>): ReadonlyArray<Problem.Problem> => [
  ...(score.look === undefined || looks[score.look] !== undefined ? [] : [noneNamed("score-no-look", "/look", `The score starts in the look "${score.look}", which it doesn't name.`, score.look, looks, "look")]),
  ...Object.entries(looks).flatMap(([name, look]) =>
    look.rules.flatMap((rule, at) =>
      ([["set", rule.set], ["else", rule.else]] as const).flatMap(([key, channels]) => {
        const left = Object.keys(channels ?? {}).filter((channel) => !(channel in Channel.Paint.fields) && channel !== "move")
        return left.length === 0 ? [] : [problem("look-not-paint", `/looks/${name}/rules/${at}/${key}`, `The look "${name}"'s rule ${at} sets ${Problem.quoted(left)}, which a Restyle leaves out.`, "A Restyle repaints the drawing and moves nothing: it reads a rule's paint channels alone.", "Set what lays out on the figure the score draws, or change the model with an Edit.", undefined, "warning")]
      })
    )
  )
]

/** A change of a channel's: when it ends, and its cue's place in the score. */
type Busy = Readonly<{ end: number; index: number }>

/**
 * What resolves a score's cues, each problem it finds added: each cue's span, the drawing of a model in a look, and a
 * cue played from the moment before it: its change, none where it starts before the change of its channel before it
 * has ended or has a problem.
 */
const resolverOf = <Model>(module: Type.Module<Model>, score: Score<Model>, options: Options<Model>, problems: Array<Problem.Problem>) => {
  const { draw: own, drag: performer, ...at } = options
  const previews = new Map<number, ReadonlyArray<Picture>>()
  const draw = (model: Model): Picture => (own === undefined ? Type.still(module.type, model, at) : own(model))
  const fits = Schema.is(module.Model)
  const looks = score.looks ?? {}
  const drawIn = lookedBy(module, looks, draw)
  const words = score.words ?? {}
  const ids = new Map<string, number>()
  score.cues.forEach((cue, index) => {
    if (cue.id === undefined) return
    if (ids.has(cue.id)) problems.push(problem("cue-id-twice", `/cues/${index}/id`, `Cues ${ids.get(cue.id)} and ${index} are both named "${cue.id}".`, "An anchor's after names one cue.", "Give each cue a name of its own."))
    else ids.set(cue.id, index)
  })
  // Each cue's span, worked out once, and the cues being worked out, so anchors that wait on each other are found.
  const spans = new Map<number, readonly [number, number] | undefined>()
  const working = new Set<number>()
  const anchorOf = (anchor: Cue.Anchor, index: number, path: string): number | undefined =>
    resolveAnchor(anchor, path, {
      prefix: "cue",
      container: "the score",
      words,
      cueNames: () => [...ids.keys()],
      afterEnd: (name) => {
        const other = ids.get(name)
        return other === undefined ? "missing" : spanOf(other)?.[1]
      },
      who: () => `Cue ${index}`,
      problems
    })
  const spanOf = (index: number): readonly [number, number] | undefined => {
    if (spans.has(index)) return spans.get(index)
    const cue = score.cues[index]
    if (cue === undefined) return undefined
    if (working.has(index)) {
      problems.push(problem("cue-cycle", `/cues/${index}/at`, `Cue ${index} waits on a cue that waits on it.`, "Anchors that wait on each other have no time.", "Anchor one of them on a time or a word."))
      spans.set(index, undefined)
      return undefined
    }
    working.add(index)
    const at = anchorOf(cue.at, index, `/cues/${index}/at`)
    const until = cue._tag === "Follow" && at !== undefined ? anchorOf(cue.until, index, `/cues/${index}/until`) : undefined
    working.delete(index)
    let span: readonly [number, number] | undefined
    if (at !== undefined) {
      const length = cue._tag === "Follow" ? Math.max(0, (until ?? at) - at) : cue.duration ?? Cue.LENGTH[cue._tag]
      span = cue.align === "lands" && cue._tag !== "Follow" ? [at - length, at] : [at, at + length]
      if (cue._tag === "Follow" && until !== undefined && until < at) problems.push(problem("cue-backward", `/cues/${index}/until`, `Cue ${index} follows until before it starts.`, "A follow keeps a part in view from its start until its until.", "Anchor its until after its at."))
      if (span[0] < -TIE) {
        problems.push(problem("cue-too-soon", `/cues/${index}/at`, `Cue ${index} would start ${Math.round(-span[0])} ms before the score does.`, "Nothing is shown before the score starts, so the change starts with it.", "Anchor it later, or give it less time.", undefined, "warning"))
        span = [0, Math.max(0, span[1])]
      }
    }
    spans.set(index, span)
    return span
  }
  /** The model a patch leaves, held to the type, or none where it has a problem, which it adds at `where`. */
  const patched = patcher(module, fits, problems)
  /** The moment a cue but a contact leaves, from the one before, or none where the cue has a problem, which it adds. */
  const next = (now: Moment<Model>, cue: Exclude<Cue.Cue, { _tag: "Contact" }>, index: number): Moment<Model> | undefined => {
    const path = `/cues/${index}`
    const edit = (patch: ReadonlyArray<Problem.Edit>): Moment<Model> | undefined => {
      const state = patched(now.model, patch, index, `${path}/patch`)
      return state === undefined ? undefined : { ...now, model: state, ...drawIn(state, now.look) }
    }
    const camera = (cameraCue: Extract<Cue.Cue, { _tag: "Camera" | "Follow" | "Cut" }>): Moment<Model> | undefined => {
      const aim = aimOf(cameraCue, now, score.setups ?? {})
      if (aim !== undefined && (aim.camera === null || Selector.marks(now.picture, aim.camera, Part.instances(module.Model, now.model)).length > 0)) return { ...now, ...aim }
      problems.push(aim === undefined && cameraCue._tag === "Cut" ? noneNamed("cue-no-setup", `${path}/setup`, `Cue ${index} cuts to the set-up "${cameraCue.setup}", which the score doesn't name.`, cameraCue.setup, score.setups ?? {}, "set-up") : problem("cue-no-part", `${path}/${cameraCue._tag === "Cut" ? "setup" : "on"}`, `Cue ${index} aims at parts the drawing doesn't have at that time.`, "A camera aims at parts drawn when it moves: a part used before it enters is a mistake.", "Aim it at a part drawn by then, or bring the part in first."))
      return undefined
    }
    return Match.valueTags(cue, {
      Edit: ({ patch }) => edit(patch),
      Vary: ({ patch }) => edit(patch),
      Pose: ({ pose: poseName }) => {
        const named = score.poses ?? {}
        const pose = named[poseName]
        if (pose === undefined) {
          const near = Option.getOrUndefined(Problem.closest(poseName, Object.keys(named)))
          problems.push(problem("cue-no-pose", `${path}/pose`, `Cue ${index} puts on the pose "${poseName}", which the score doesn't name.`, "A Pose cue names one of the score's poses.", near === undefined ? "Name the pose in the score's poses first." : `Name a pose the score has: ${Problem.quoted(Object.keys(named))}.`, near === undefined ? undefined : { op: "replace", path: `${path}/pose`, value: near }))
          return undefined
        }
        // What the pose before it on its layer changed is put back first, then the pose put on; what puts this one
        // back is the patch from the model it leaves to the model before its own edits.
        const layer = pose.layer ?? "all"
        const rested = patched(now.model, now.poses[layer]?.back ?? [], index, `${path}/pose`)
        const state = rested === undefined ? undefined : patched(rested, pose.patch, index, `${path}/pose`)
        if (rested === undefined || state === undefined) return undefined
        return { ...now, model: state, ...drawIn(state, now.look), poses: { ...now.poses, [layer]: { name: poseName, back: JsonPatch.get(json(state), json(rested)) } } }
      },
      Restyle: ({ look }) => {
        if (look === null || looks[look] !== undefined) return { ...now, look, ...drawIn(now.model, look) }
        problems.push(noneNamed("cue-no-look", `${path}/look`, `Cue ${index} paints the drawing in the look "${look}", which the score doesn't name.`, look, looks, "look"))
        return undefined
      },
      Drag: ({ part, to }) => {
        if (performer === undefined) {
          problems.push(problem("cue-no-drag", path, `Cue ${index} drags ${part}, and the score was resolved with no drag.`, "A drag's cue drags by its type's drag, which the host gives.", "Resolve the score with the type's drag: `Score.resolve(module, score, { drag: Drag.performer(Drag.of(module)) })`."))
          return undefined
        }
        const performed = performer(now.model, part, to, (model) => drawIn(model, now.look).picture)
        if (Result.isFailure(performed) && !performed.failure.part) {
          problems.push(noPart(index, `${path}/part`, part, now.picture))
          return undefined
        }
        if (Result.isFailure(performed)) {
          const labels = performed.failure.labels
          const near = Option.getOrUndefined(Problem.closest(to, labels))
          problems.push(problem("cue-no-choice", `${path}/to`, `Cue ${index} drags ${part} to "${to}", which isn't one of its choices.`, "A drag's cue names the choice it ends on by its label.", `Name one of its choices: ${Problem.quoted(labels)}.`, near === undefined ? undefined : { op: "replace", path: `${path}/to`, value: near }))
          return undefined
        }
        if (!performed.success.lands) problems.push(problem("cue-drag-misses", `${path}/to`, `Cue ${index}'s drag of ${part} drops another state than "${to}".`, "A reader's own press and moves don't reach that choice, so the drawing jumps to it at the drag's end.", "Drag it to a choice the reader's drag reaches, or change the model with an Edit.", undefined, "warning"))
        previews.set(index, performed.success.previews)
        return { ...now, model: performed.success.choice.state, picture: performed.success.choice.picture, moves: drawIn(performed.success.choice.state, now.look).moves }
      },
      Step: ({ step }) => {
        const walked = steps(module, now.model)
        if (step !== null && step >= walked.length) {
          problems.push(problem(walked.length === 0 ? "cue-no-steps" : "cue-no-step", `${path}/step`, walked.length === 0 ? `Cue ${index} lights a step, and a ${module.type.name} of this model has none.` : `Cue ${index} lights step ${step}, and the model has ${walked.length}, from 0.`, "A step's cue lights one of the type's steps of the model.", walked.length === 0 ? "Use a Pin, which lights a part." : `Name a step from 0 to ${walked.length - 1}.`))
          return undefined
        }
        return { ...now, step }
      },
      Pin: ({ part }) => {
        if (part !== null && !now.picture.marks.some((mark) => mark.id === part)) {
          problems.push(noPart(index, `${path}/part`, part, now.picture))
          return undefined
        }
        return { ...now, pin: part }
      },
      Camera: camera,
      Follow: camera,
      Cut: camera
    })
  }
  const play = (now: Moment<Model>, busy: (channel: Cue.Channel) => Busy | undefined, index: number, start: number, end: number): Change<Model> | undefined => {
    const cue = score.cues[index]
    if (cue === undefined) return undefined
    const channel = Cue.channelOf(cue)
    const before = busy(channel)
    if (before !== undefined && start < before.end - TIE) {
      problems.push(problem("cue-overlap", `/cues/${index}/at`, `Cue ${index} starts before cue ${before.index} ends, and both change the ${channel}.`, "A frame shows one change of the model, one of its light and one of the camera at once.", `Start it at ${Math.round(before.end)} ms or later, or anchor it after cue ${before.index}.`))
      return undefined
    }
    const after = cue._tag === "Contact" ? now : next(now, cue, index)
    if (after === undefined) return undefined
    const drawn = previews.get(index)
    return { cue, index, channel, start, end, before: now, after, ...(drawn === undefined ? {} : { previews: drawn }) }
  }
  return { fits, drawIn, spanOf, play }
}

/** A score's timeline from its changes: how long it lasts, its points, and its problems, one added where its duration is shorter than its changes. */
const timelineOf = <Model>(module: Type.Module<Model>, score: Score<Model>, first: Moment<Model>, changes: ReadonlyArray<Change<Model>>, problems: Array<Problem.Problem>, { fits, drawIn }: ReturnType<typeof resolverOf<Model>>): Timeline<Model> => {
  const last = Math.max(0, ...changes.map((change) => change.end))
  if (score.duration !== undefined && score.duration < last - TIE) problems.push(problem("cue-past-end", "/duration", `The score is ${score.duration} ms long, and its last change ends at ${Math.round(last)}.`, "A score lasts until its last change ends.", `Make it ${Math.ceil(last)} ms or longer.`, { op: "replace", path: "/duration", value: Math.ceil(last) }, "warning"))
  const duration = Math.max(score.duration ?? 0, last)
  const points = [0, ...changes.flatMap((change) => [change.start, change.end]), duration]
    .sort((a, b) => a - b)
    .filter((point, at, all) => at === 0 || point - (all[at - 1] ?? 0) > TIE)
  return {
    score,
    first,
    changes,
    duration,
    points,
    problems,
    drawn: (state, painted = null) => (fits(state) ? drawIn(state, painted).picture : undefined),
    steps: (state) => (fits(state) ? steps(module, state) : []),
    parts: (state) => Part.instances(module.Model, state)
  }
}

/**
 * The score resolved on its type: each anchor in milliseconds, on the words where it is on a word, each change's span
 * (a cue that `lands` ends on its anchor), each model made by its cue's JSON Patch and held to its type's Model and
 * check, a drag's by the choice its label names, a step held to the type's steps and a pin, a camera and a follow to
 * the parts the moment draws, and every problem at once, each at its path in the score: a word or a line the words
 * don't have, an `after` no cue's id names, anchors that wait on each other, two changes of one channel at once, a
 * model its type refuses, and a part a cue names before it is drawn. Read like Cron: data in, data out, no clock.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const resolve = <Model>(module: Type.Module<Model>, score: Score<Model>, options: Options<Model> = {}): Timeline<Model> => {
  const problems: Array<Problem.Problem> = [...lookProblems(score, score.looks ?? {})]
  const resolver = resolverOf(module, score, options, problems)
  const order = score.cues.flatMap((_, index) => {
    const span = resolver.spanOf(index)
    return span === undefined ? [] : [{ index, start: span[0], end: span[1] }]
  }).sort((a, b) => a.start - b.start || a.index - b.index)
  const looks = score.looks ?? {}
  const look = score.look !== undefined && looks[score.look] !== undefined ? score.look : null
  const first: Moment<Model> = { model: score.model, ...resolver.drawIn(score.model, look), step: null, pin: null, camera: null, pad: 16, poses: {}, look, setup: null }
  const changes: Array<Change<Model>> = []
  const busy: Partial<Record<Cue.Channel, Busy>> = {}
  for (const { index, start, end } of order) {
    const change = resolver.play(changes.at(-1)?.after ?? first, (channel) => busy[channel], index, start, end)
    if (change === undefined) continue
    busy[change.channel] = { end, index }
    changes.push(change)
  }
  return timelineOf(module, score, first, changes, problems, resolver)
}

/**
 * A timeline with one cue more, at the end of its score's cues: the timeline `resolve` gives the score with it, the
 * cue's problems after the rest. A cue that starts no sooner than any before it is played on from the last change, so
 * a score folded onto its timeline one cue at a time costs one resolve of it, as a scene's model track folds; one that
 * starts sooner, or is named where a cue before it waits on a name no cue has, resolves the score again. The options
 * are the ones the timeline was resolved with.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const extend = <Model>(module: Type.Module<Model>, timeline: Timeline<Model>, cue: Cue.Cue, options: Options<Model> = {}): Timeline<Model> => {
  const score: Score<Model> = { ...timeline.score, cues: [...timeline.score.cues, cue] }
  const index = timeline.score.cues.length
  const problems: Array<Problem.Problem> = []
  const resolver = resolverOf(module, score, options, problems)
  const span = resolver.spanOf(index)
  if ((cue.id !== undefined && timeline.problems.some((each) => each.code === "cue-no-cue")) || (span !== undefined && timeline.score.cues.some((_, at) => (resolver.spanOf(at)?.[0] ?? -Infinity) > span[0]))) return resolve(module, score, options)
  const change = span === undefined ? undefined : resolver.play(timeline.changes.at(-1)?.after ?? timeline.first, (channel) => timeline.changes.filter((each) => each.channel === channel).at(-1), index, span[0], span[1])
  // Its own problems alone: the resolver finds again those of the cues it waits on.
  const own = `/cues/${index}`
  const kept = [...timeline.problems.filter((each) => each.code !== "cue-past-end"), ...problems.filter((each) => each.path === own || each.path.startsWith(`${own}/`))]
  return timelineOf(module, score, timeline.first, change === undefined ? timeline.changes : [...timeline.changes, change], kept, resolver)
}

/** A cue's problem with a part the drawing doesn't have at that time, by its mark's id. */
const noPart = (index: number, path: string, part: string, picture: Picture): Problem.Problem => {
  const named = picture.marks.map((mark) => mark.id)
  const near = Option.getOrUndefined(Problem.closest(part, named))
  return problem("cue-no-part", path, `Cue ${index} names ${part}, which the drawing doesn't have at that time.`, "A cue names a part drawn when it comes: a part used before it enters is a mistake.", near === undefined ? "Name a part drawn by then, or bring it in first." : `Name a part drawn by then, such as ${near}.`, near === undefined ? undefined : { op: "replace", path, value: near })
}

// ---------------------------------------------------------------------------------------------- getters

/**
 * A contact of a score as a page takes it, the shape a browser's glue sends as input: when, in milliseconds from the
 * score's start; what the page is sent; where, a point or a place of the page's layout; and, where the cue gives
 * them, a label, the part that touches and the keys typed. effect-diagram/score/act's `Contact.Contact` is its Schema.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Contact = Readonly<{
  t: number
  kind: Extract<Cue.Cue, { _tag: "Contact" }>["kind"]
  at: Extract<Cue.Cue, { _tag: "Contact" }>["on"]
  label?: string | undefined
  by?: string | undefined
  text?: string | undefined
}>

/**
 * Every contact of a resolved score, in the order they come: what a browser's glue sends a page as input, each on
 * the time its anchor resolved to, a word of the script or another cue's end.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const contacts = (timeline: Timeline): ReadonlyArray<Contact> =>
  timeline.changes.flatMap((change) =>
    change.cue._tag === "Contact"
      ? [{
        t: change.start,
        kind: change.cue.kind,
        at: change.cue.on,
        ...(change.cue.label === undefined ? {} : { label: change.cue.label }),
        ...(change.cue.by === undefined ? {} : { by: change.cue.by }),
        ...(change.cue.text === undefined ? {} : { text: change.cue.text })
      }]
      : []
  )

/**
 * A change playing at a time, and its share of its own time, from 0 to 1.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Playing = Readonly<{ change: Change; share: number }>

/**
 * What a score shows at a time: the moment it last came to, and, of each channel, the change playing then.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Now = Readonly<{ ms: number; moment: Moment; model?: Playing | undefined; light?: Playing | undefined; camera?: Playing | undefined }>

/** Whether a change plays at a time: from its start, until a time on its end, which shows the moment after it. */
const plays = (change: Change, ms: number): boolean => ms >= change.start - TIE && ms < change.end - TIE

/**
 * What the score shows at a time, held to its start and end: the moment the last change started by then leaves, and
 * each channel's change playing then with its share. A time on a change's end shows the moment after it.
 * Data-first or in a pipe.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const at: {
  (ms: number): (timeline: Timeline) => Now
  (timeline: Timeline, ms: number): Now
} = /* @__PURE__ */ Function.dual(2, (timeline: Timeline, ms: number): Now => {
  const time = Num.clamp(ms, { minimum: 0, maximum: timeline.duration })
  let moment = timeline.first
  const playing: { model?: Playing; light?: Playing; camera?: Playing } = {}
  for (const change of timeline.changes) {
    if (change.start - TIE > time) break
    moment = change.after
    if (change.channel !== "contact" && plays(change, time)) playing[change.channel] = { change, share: change.end - change.start <= 0 ? 1 : Num.clamp((time - change.start) / (change.end - change.start), { minimum: 0, maximum: 1 }) }
  }
  return { ms: time, moment, ...playing }
})

/**
 * The first point of the score after a time, a change's start or end or the score's own, or none after its end.
 * Data-first or in a pipe.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const next: {
  (ms: number): (timeline: Timeline) => number | undefined
  (timeline: Timeline, ms: number): number | undefined
} = /* @__PURE__ */ Function.dual(2, (timeline: Timeline, ms: number): number | undefined => timeline.points.find((point) => point > ms + TIE))

/**
 * The last point of the score before a time, or none before its start. Data-first or in a pipe.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const prev: {
  (ms: number): (timeline: Timeline) => number | undefined
  (timeline: Timeline, ms: number): number | undefined
} = /* @__PURE__ */ Function.dual(2, (timeline: Timeline, ms: number): number | undefined => timeline.points.reduce<number | undefined>((last, point) => (point < ms - TIE ? point : last), undefined))

/**
 * When each change starts, in order, once each: where a reader seeks to.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const starts = (timeline: Timeline): ReadonlyArray<number> =>
  timeline.changes.map((change) => change.start).filter((start, at, all) => at === 0 || start - (all[at - 1] ?? 0) > TIE)

/**
 * How long to wait from a time to the next frame worth showing at a rate of frames a second: a frame's length while a
 * change plays, a part moves or the camera pushes in or is held by hand, held to land on the next point, and from a
 * rest the time to the next point, where the next change starts or the score ends; none at the end. So frames land on
 * each change's start and end, and a rest where nothing moves is one frame.
 * Data-first or in a pipe.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const wait: {
  (ms: number, fps: number): (timeline: Timeline) => number | undefined
  (timeline: Timeline, ms: number, fps: number): number | undefined
} = /* @__PURE__ */ Function.dual(3, (timeline: Timeline, ms: number, fps: number): number | undefined => {
  const to = next(timeline, ms)
  if (to === undefined) return undefined
  const moment = at(timeline, ms).moment
  if (!timeline.changes.some((change) => plays(change, ms)) && Object.keys(moment.moves).length === 0 && !roves(timeline, moment)) return to - ms
  const frame = 1000 / fps
  return to - ms <= frame + TIE ? to - ms : frame
})

/**
 * The times of the frames worth showing at a rate of frames a second, from the score's start to its end, each the one
 * before it and `wait`.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const times: {
  (fps: number): (timeline: Timeline) => ReadonlyArray<number>
  (timeline: Timeline, fps: number): ReadonlyArray<number>
} = /* @__PURE__ */ Function.dual(2, (timeline: Timeline, fps: number): ReadonlyArray<number> => {
  const out = [0]
  let ms = 0
  for (let gap = wait(timeline, ms, fps); gap !== undefined; gap = wait(timeline, ms, fps)) {
    ms += gap
    out.push(ms)
  }
  return out
})

// ---------------------------------------------------------------------------------------------- frames

/**
 * What a score shows at a time: the picture, and the view of it the camera shows, a box in the picture's pixels.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Frame = Readonly<{ ms: number; picture: Picture; view: Box }>

/** How a change of the model and of its light eases, as a board's motion does; and a camera, in and out. */
const EASE: Motion.Easing = "cubic-out"
const CAMERA: Motion.Easing = { kind: "bezier", x1: 0.65, y1: 0, x2: 0.35, y2: 1 }

/** How far either side of a time a follow looks at its part, and how many times it looks, for a window's mean. */
const WINDOW = { reach: 200, looks: 9 } as const

const isPartOf = (part: string, id: string): boolean => id === part || id.startsWith(`${part}:`)

/** The ids of a picture's parts: each mark's id that isn't a part of one before it, in order. */
const partsOf = (marks: ReadonlyArray<Mark.Mark>): ReadonlyArray<string> =>
  marks.reduce<Array<string>>((parts, mark) => (parts.some((part) => isPartOf(part, mark.id)) ? parts : [...parts, mark.id]), [])

/** A JSON pointer as a path, its places in lists as numbers. */
const pathOf = (pointer: string): ReadonlyArray<string | number> =>
  pointer.split("/").slice(1).map(JsonPointer.unescapeToken).map((key) => (/^\d+$/.test(key) ? Number(key) : key))

const startsWith = (of: Mark.Of, path: ReadonlyArray<string | number>): boolean => path.every((key, at) => of[at] === key)

/** The parts of an Edit in the order its cue names: as read, as drawn, by the type's steps, by a list or by their ids. */
const orderOf = (timeline: Timeline, change: Change, order: Cue.Order): ReadonlyArray<string> => {
  const marks = [...change.after.picture.marks, ...change.before.picture.marks.filter((mark) => !change.after.picture.marks.some((each) => each.id === mark.id))]
  const parts = partsOf(marks)
  const at = (part: string) => marks.find((mark) => mark.id === part)
  if (typeof order !== "string") {
    if (!("list" in order)) return order
    const list = pathOf(order.list)
    return parts
      .map((part) => [part, at(part)?.of] as const)
      .flatMap(([part, of]) => (of === undefined || !startsWith(of, list) || typeof of[list.length] !== "number" ? [] : [[part, Number(of[list.length])] as const]))
      .sort((a, b) => a[1] - b[1])
      .map(([part]) => part)
  }
  if (order === "drawn") return parts
  if (order === "reading") {
    const box = (part: string) => Mark.bounds(at(part) ?? { id: part, role: "", of: [], shape: { type: "box", x: 0, y: 0, width: 0, height: 0 } })
    return [...parts].sort((a, b) => box(a).y - box(b).y || box(a).x - box(b).x)
  }
  const steps = timeline.steps(change.after.model)
  return steps.flatMap((step) => parts.filter((part) => step.some((path) => startsWith(at(part)?.of ?? [], path)))).filter((part, index, all) => all.indexOf(part) === index)
}

/** Each Edit's and Drag's motion, planned once. */
const plans = new WeakMap<Change, Motion.Plan>()

/** The motion of an Edit or a Drag: staged, or its parts one after another in its order, its lines drawn on where it traces them. */
const planOf = (timeline: Timeline, change: Change): Motion.Plan => {
  const planned = plans.get(change)
  if (planned !== undefined) return planned
  const plain = Motion.plan(change.before.picture, change.after.picture, { duration: Math.max(1, change.end - change.start), easing: EASE })
  const cue = change.cue
  const timed = cue._tag === "Edit" && cue.order !== undefined ? Motion.staggered(plain, orderOf(timeline, change, cue.order), cue.overlap ?? 0) : Motion.staged(plain)
  const lines = timed.tracks.flatMap((track) => {
    const mark = track.kind === "enters" ? track.to : track.kind === "leaves" ? track.from : undefined
    return mark !== undefined && mark.shape.type === "path" && (mark.fill === undefined || mark.fill === "none") ? [mark.id] : []
  })
  const plan = cue._tag === "Edit" && cue.trace === true ? Motion.traced(timed, lines) : timed
  plans.set(change, plan)
  return plan
}

/**
 * A Vary at a share: the model between its two, drawn, where what only one end draws comes or goes in its stage of a
 * staged motion between the ends; the nearer end where the model between isn't one the type draws.
 */
const varied = (timeline: Timeline, change: Change, share: number): Picture => {
  const { before, after } = change
  if (share <= 0) return before.picture
  const eased = Motion.ease(EASE, share)
  const drawn = timeline.drawn(Between.between(before.model, after.model, eased, Between.keysOf(timeline.parts(before.model)), Between.keysOf(timeline.parts(after.model))), before.look)
  const ends = Motion.frame(planOf(timeline, change), share)
  if (drawn === undefined) return ends
  const both = (id: string) => before.picture.marks.some((mark) => mark.id === id) && after.picture.marks.some((mark) => mark.id === id)
  const own = new Set(drawn.marks.map((mark) => mark.id))
  const marks = [
    ...drawn.marks.map((mark) => (both(mark.id) ? mark : ends.marks.find((each) => each.id === mark.id) ?? Mark.fade(mark, Motion.ease(EASE, share)))),
    // What goes, fading in its stage, and what both ends draw that the model between them doesn't, an axis's sixth
    // tick where the range between counts five, walked from one place to the other: the marks before the drawing lacks.
    ...ends.marks.filter((mark) => !own.has(mark.id) && before.picture.marks.some((each) => each.id === mark.id))
  ]
  return { ...drawn, width: Math.max(drawn.width, ends.width), height: Math.max(drawn.height, ends.height), marks }
}

/** How much of a Drag's time the reader's moves take: the rest is the release, the drawing settling into the drop's. */
const MOVES = 5 / 6

/**
 * A Drag at a share: the reader's drag performed over the first five sixths of the time, each step's drawing in an
 * even share of it and blended into the next; then the release, the last step's drawing settling into the drop's,
 * which the moment after it is, eased as a board's release is, so it comes to rest.
 */
const dragged = (change: Change, share: number): Picture => {
  const pictures = change.previews ?? [change.before.picture]
  const last = pictures[pictures.length - 1] ?? change.before.picture
  if (share >= MOVES) return Motion.frame(Motion.plan(last, change.after.picture, { duration: 1, easing: EASE }), (share - MOVES) / (1 - MOVES))
  const at = Math.max(0, share / MOVES) * (pictures.length - 1)
  const from = pictures[Math.floor(at)] ?? last
  const to = pictures[Math.ceil(at)] ?? last
  return to === from ? from : PictureOps.lerp(from, to, at - Math.floor(at))
}

/** The model's picture at a time: a change of it at its share, or the moment's own. */
const modelAt = (timeline: Timeline, now: Now): Picture => {
  const playing = now.model
  if (playing === undefined) return now.moment.picture
  const { change, share } = playing
  return change.cue._tag === "Vary" || change.cue._tag === "Pose" ? varied(timeline, change, share) : change.cue._tag === "Drag" ? dragged(change, share) : Motion.frame(planOf(timeline, change), share)
}

/** A picture lit as a moment lights it: its pin and its step of the model's steps, or as it is where neither is. */
const litBy = (timeline: Timeline, picture: Picture, moment: Moment): Picture =>
  moment.pin === null && moment.step === null
    ? picture
    : Paint.lit(picture, { ...(moment.pin === null ? {} : { pin: moment.pin }), ...(moment.step === null ? {} : { step: moment.step, steps: timeline.steps(moment.model) }) })

/**
 * A moment's drawing as a frame at rest shows it: lit by its pin and by its step of the model's steps.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const lit = (timeline: Timeline, moment: Moment): Picture => litBy(timeline, moment.picture, moment)

/** The view a moment's camera aims at in a picture. */
const viewAt = (timeline: Timeline, picture: Picture, moment: Moment): Box => Camera.aimed(picture, moment.camera, moment.pad, timeline.parts(moment.model))

/**
 * The view while no camera moves: the moment's camera's aim; or, where it takes in the whole while a change of the
 * model plays, whose frames are drawn at the size of the bigger end, the whole before it grown to the whole after,
 * eased as the change is, so the drawing doesn't jump at the change's start.
 */
const heldView = (timeline: Timeline, picture: Picture, now: Now): Box => {
  const playing = now.model
  if (playing === undefined || playing.change.before.camera !== null || playing.change.after.camera !== null) return viewAt(timeline, picture, now.moment)
  const [from, to] = [View.whole(playing.change.before.picture), View.whole(playing.change.after.picture)]
  const eased = Motion.ease(EASE, playing.share)
  const mix = (a: number, b: number) => a + (b - a) * eased
  return { x: mix(from.x, to.x), y: mix(from.y, to.y), width: mix(from.width, to.width), height: mix(from.height, to.height) }
}

/** How much wider a push's view is as it starts than its framing, and how far a hand-held's drifts at the most, as a
 * share of its width. */
const PUSH = 1.25
const DRIFT = 0.01

/** The camera set-up a moment's camera is in, none where a Camera or a Follow aims it. */
const setupOf = (timeline: Timeline, moment: Moment): Setup | undefined => (moment.setup === null ? undefined : timeline.score.setups?.[moment.setup])

/** Whether a moment's view moves while nothing changes: in a push or a hand-held set-up. */
const roves = (timeline: Timeline, moment: Moment): boolean => {
  const kind = setupOf(timeline, moment)?.kind
  return kind === "push" || kind === "hand-held"
}

/** A hand-held's drift at a time on one axis, from -1 to 1: two slow waves, a function of the time alone. */
const drift = (ms: number, axis: number): number => 0.6 * Math.sin((2 * Math.PI * ms) / 2300 + 1.7 * axis) + 0.4 * Math.sin((2 * Math.PI * ms) / 970 + 0.4 * axis)

/** The view a moment's set-up gives at a time from the view its framing aims at: a push's, a quarter wider when the
 * camera last changed and narrowing, eased, to its framing by when it next does or the score ends; a hand-held's,
 * drifting round it; as it is for full and close. */
const shot = (timeline: Timeline, moment: Moment, ms: number, view: Box): Box => {
  const kind = setupOf(timeline, moment)?.kind
  if (kind === "hand-held") return { ...view, x: view.x + DRIFT * view.width * drift(ms, 0), y: view.y + DRIFT * view.width * drift(ms, 1) }
  if (kind !== "push") return view
  const cameras = timeline.changes.filter((change) => change.channel === "camera")
  const from = Math.max(0, ...cameras.filter((change) => change.end <= ms + TIE).map((change) => change.end))
  const to = Math.min(timeline.duration, ...cameras.filter((change) => change.start > ms + TIE).map((change) => change.start))
  const by = PUSH + (1 - PUSH) * Motion.ease(EASE, to - from <= TIE ? 1 : Num.clamp((ms - from) / (to - from), { minimum: 0, maximum: 1 }))
  return { x: view.x + (view.width * (1 - by)) / 2, y: view.y + (view.height * (1 - by)) / 2, width: view.width * by, height: view.height * by }
}

/** The view a frame shows, aimed at the drawing before its parts move: as the moment's camera aims, as its set-up
 * gives it at the time, on the path between a Camera's or a Cut's two views, or a Follow's kept on its part. */
const viewIn = (timeline: Timeline, model: Picture, now: Now): Box => {
  const camera = now.camera
  if (camera === undefined) return shot(timeline, now.moment, now.ms, heldView(timeline, model, now))
  const { change, share } = camera
  if (change.cue._tag === "Follow") {
    const on = change.cue.on
    const looks = Array.from({ length: WINDOW.looks }, (_, look) => Num.clamp(now.ms - WINDOW.reach + (2 * WINDOW.reach * look) / (WINDOW.looks - 1), { minimum: change.start, maximum: change.end }))
    const views = looks.map((time) => Camera.aimed(modelAt(timeline, at(timeline, time)), on, change.after.pad, timeline.parts(at(timeline, time).moment.model)))
    return Camera.followed(views, Camera.aimed(model, on, change.after.pad, timeline.parts(now.moment.model)))
  }
  const ends = [shot(timeline, change.before, change.start, viewAt(timeline, model, change.before)), shot(timeline, change.after, change.end, viewAt(timeline, model, change.after))] as const
  return Camera.between(ends[0], ends[1], Motion.ease(CAMERA, share))
}

/** Each mark's moves at a time, by weight: the moment's, or the two moments of a change of the model, weighed by its
 * eased share, so a move a change brings fades in and one it takes away fades out. */
const movingAt = (now: Now): ReadonlyMap<string, ReadonlyArray<readonly [Moves.Move, number]>> => {
  const playing = now.model
  const eased = playing === undefined ? 1 : Motion.ease(EASE, playing.share)
  const sides: ReadonlyArray<readonly [Moment, number]> = playing === undefined ? [[now.moment, 1]] : [[playing.change.before, 1 - eased], [playing.change.after, eased]]
  const out = new Map<string, ReadonlyArray<readonly [Moves.Move, number]>>()
  for (const [moment, weight] of sides) {
    for (const [id, move] of Object.entries(moment.moves)) {
      const each = out.get(id) ?? []
      out.set(id, each.some(([one]) => one === move) ? each.map(([one, was]) => [one, one === move ? was + weight : was] as const) : [...each, [move, weight] as const])
    }
  }
  return out
}

/** A frame's picture with each mark its moments move moved at the frame's time. */
const movedIn = (picture: Picture, now: Now): Picture => {
  const moving = movingAt(now)
  if (moving.size === 0) return picture
  return { ...picture, marks: picture.marks.map((mark) => Moves.moved(mark, moving.get(mark.id) ?? [], now.ms)) }
}

/**
 * What the score shows at a time, drawn fresh from its data, so any time can be drawn in any order: between changes
 * the drawing itself, lit by its pin and step and seen as its camera aims; an Edit's or a Drag's motion at its share,
 * staged or in its order; a Vary's model between its two, drawn; a Step's or a Pin's light blended from the one before;
 * a Camera's view on the path between its two; and a Follow's view kept on its part, the mean of its views over 400
 * ms. Each part a look moves is moved at the time, once the view is aimed, so the camera holds still while it does.
 * Data-first or in a pipe.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const frame: {
  (ms: number): <Model>(timeline: Timeline<Model>) => Frame
  <Model>(timeline: Timeline<Model>, ms: number): Frame
} = /* @__PURE__ */ Function.dual(2, (timeline: Timeline, ms: number): Frame => {
  const now = at(timeline, ms)
  const model = modelAt(timeline, now)
  const light = now.light
  const picture = light === undefined
    ? litBy(timeline, model, now.moment)
    : Motion.frame(Motion.plan(litBy(timeline, model, light.change.before), litBy(timeline, model, light.change.after), { duration: 1, easing: EASE }), light.share)
  return { ms: now.ms, picture: movedIn(picture, now), view: viewIn(timeline, model, now) }
})
