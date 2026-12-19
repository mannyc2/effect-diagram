/**
 * A recorded run, run again: what it drew or checked (its `Recipe`), drawn or checked afresh in this process under the
 * TestClock, set to when the run began, and the two runs' bundles compared. Both are read the same way (`outcomeOf`), so
 * what is compared is what each recorded: the problems, the failed laws and defects, and the finished scene's boxes.
 *
 * A recipe is what a run needs to be run again. A host that knows it says it in the bundle's meta (`metaOf`), and a
 * reproducer holds it as `recipe.json`. Else it is read from what the run recorded (`recipeIn`): the law and the seed
 * of a check, or the seed of a soak, draw the same models again. A draw of a file by the command is drawn from the file
 * (`recipeOf`), where it is still there.
 *
 * Nothing in a bundle is run as code: a recipe names a built-in type and holds data, and a model is salvaged by its
 * type as any input is.
 */
import * as Digest from "@effect-diagram/doc/Digest"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Text from "@effect-diagram/text/Text"
import * as Types from "@effect-diagram/types/Types"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import * as Geometry from "./geometryQuestion.ts"

// ── What to run ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Where a hand is on a board: a point of the scene, or the middle of a part (`/nodes/a`). */
const At = Schema.Union([Schema.String, Schema.Struct({ x: Schema.Finite, y: Schema.Finite })])

/** One thing done to a board, as `Testing.TestSession` does it. */
export const Step = Schema.Union([
  Schema.TaggedStruct("Press", { at: At }),
  Schema.TaggedStruct("Drag", { from: At, to: At, steps: Schema.optionalKey(Schema.Int) }),
  Schema.TaggedStruct("Move", { at: At }),
  Schema.TaggedStruct("Release", { at: At }),
  Schema.TaggedStruct("Cancel", {}),
  Schema.TaggedStruct("Edit", { patch: Patch.Patch }),
  Schema.TaggedStruct("Resize", { width: Schema.Finite }),
  Schema.TaggedStruct("Frame", { ms: Schema.optionalKey(Schema.Finite) }),
  Schema.TaggedStruct("Undo", {}),
  Schema.TaggedStruct("Redo", {})
])
export type Step = typeof Step.Type

/** How text was measured: each character the same (`Testing.fixedText`, unless said), or by the built-in fonts. */
const Measured = Schema.optionalKey(Schema.Literals(["fixed", "fonts"]))

/** What runs a recorded run again: a draw, a type's laws from a seed, or a board and what was done to it. */
export const Recipe = Schema.Union([
  Schema.TaggedStruct("Draw", {
    type: Schema.String,
    model: Schema.Json,
    width: Schema.optionalKey(Schema.Finite),
    text: Measured
  }),
  Schema.TaggedStruct("Laws", {
    type: Schema.String,
    seed: Schema.Int,
    runs: Schema.Natural,
    law: Schema.optionalKey(Schema.String)
  }),
  Schema.TaggedStruct("Board", {
    type: Schema.String,
    model: Schema.Json,
    width: Schema.optionalKey(Schema.Finite),
    text: Measured,
    steps: Schema.Array(Step)
  })
])
export type Recipe = typeof Recipe.Type

/** `Step`'s variants, matched by tag. */
const { $match: matchStep } = Data.taggedEnum<Step>()
/** `Recipe`'s variants, told apart and matched by tag. */
const { $is: isRecipe, $match: matchRecipe } = Data.taggedEnum<Recipe>()
/** Whether a recipe runs a type's laws from a seed. */
export const isLaws = isRecipe("Laws")

/** Whether an event is a unit of work's wide event. */
const isWide = Observe.Event.isAnyOf(["WideEvent"])
/** Whether an event is a failure reported. */
const isFailure = Observe.Event.isAnyOf(["Failure"])

const RecipeJson = Schema.fromJsonString(Recipe)
const encodeRecipe = Schema.encodeEffect(RecipeJson)
/** A recipe read from its JSON text, as a bundle's meta or a reproducer's `RECIPE_FILE` holds it. */
export const decodeRecipe = Schema.decodeUnknownEffect(RecipeJson)

/** The meta key a bundle holds its recipe under, as JSON. */
export const RECIPE = "repro.recipe"

/** The file a reproducer holds its recipe in. */
export const RECIPE_FILE = "recipe.json"

/** A recipe as JSON text: what `RECIPE_FILE` holds. */
export const textOf = (recipe: Recipe): Effect.Effect<string> => Effect.orDie(encodeRecipe(recipe))

/** A recipe as a bundle's meta, for a host that knows what it ran. */
export const metaOf = (recipe: Recipe): Effect.Effect<Observe.Attrs> =>
  Effect.map(textOf(recipe), (text) => ({ [RECIPE]: text }))

/** A run could not be run again: why, for whoever asked. */
export class ReproError extends Schema.TaggedError<
  ReproError,
  { readonly "~effect-diagram/dev/ReproError": unique symbol }
>()("ReproError", { message: Schema.String }) {}

/** One model a law checked: the law, its type and seed, which check it was, whether it held, and why not. */
interface Check {
  readonly law: string
  readonly type: string
  readonly seed: number
  readonly run: number
  readonly ok: boolean
  readonly message?: string | undefined
}

const MODEL_SPAN = "effect-diagram/law/model"

const checkFrom = (attrs: Observe.Attrs, ok: boolean): ReadonlyArray<Check> => {
  const { law, message, run, seed, type } = attrs
  return Predicate.isString(law) && Predicate.isString(type) && Predicate.isNumber(seed) && Predicate.isNumber(run)
    ? [{ law, type, seed, run, ok, ...(Predicate.isString(message) ? { message } : {}) }]
    : []
}

/** The checks a run's wide events tell of, or its spans where it kept no wide event (which say no message). */
const checksOf = (bundle: Observe.TraceBundle): ReadonlyArray<Check> => {
  const told = Array.flatMap(
    bundle.entries,
    ({ event }) => isWide(event) && event.unit === "law/model" ? checkFrom(event.fields, event.ok) : []
  )
  return told.length > 0
    ? told
    : Array.flatMap(bundle.spans, (s) => (s.name === MODEL_SPAN ? checkFrom(s.attrs, s.ok) : []))
}

const diagramOf = (type: string) =>
  Option.map(Array.findFirst(Types.all, (codec) => codec.diagram.name === type), (codec) => codec.diagram)

/** The models a law draws unless told (`LawOptions.runs`). */
const RUNS = 50

/**
 * How many models each law drew. It sets how large each one is, so another count draws other models from the same seed.
 * A law that held checked all of them, after the type's example: what most of the laws that held say is the count. A
 * law that failed stopped early or went on to shrink, and says nothing.
 */
const runsOf = (checks: ReadonlyArray<Check>, type: string): number => {
  const counts = Array.flatMap(
    Record.values(Array.groupBy(checks, (c) => c.law)),
    (of) => Array.every(of, (c) => c.ok) ? [Array.reduce(of, 0, (most, c) => Math.max(most, c.run + 1))] : []
  )
  const given = Option.match(diagramOf(type), {
    onNone: () => 0,
    onSome: (d) => (Schema.is(d.schema)(d.guide.example) ? 1 : 0)
  })
  const voted = Record.values(Array.groupBy(counts, (n) => `${n}`))
  const most = Array.reduce(
    voted,
    [] as ReadonlyArray<number>,
    (best, same) => (same.length > best.length ? same : best)
  )
  return Option.match(Array.head(most), { onNone: () => RUNS, onSome: (n) => Math.max(0, n - given) })
}

/** The laws a run checked, as what runs them again: those of its first failure, else of its first check. */
const lawsIn = (bundle: Observe.TraceBundle): Option.Option<Recipe> => {
  const checks = checksOf(bundle)
  const failed = Array.findFirst(checks, (c) => !c.ok)
  return Option.map(Option.orElse(failed, () => Array.head(checks)), (check): Recipe => ({
    _tag: "Laws",
    type: check.type,
    seed: check.seed,
    runs: runsOf(Array.filter(checks, (c) => c.type === check.type && c.seed === check.seed), check.type),
    ...(Option.isSome(failed) ? { law: check.law } : {})
  }))
}

/** A soak's seed, as its root span says it (ended or still open): for a run that kept none of its checks. */
const soakIn = (bundle: Observe.TraceBundle): Option.Option<Recipe> => {
  const roots = [
    ...Array.map(bundle.spans, (s) => [s.name, s.attrs] as const),
    ...Array.map(bundle.breadcrumbs ?? [], (c) => [c.name, c.attributes] as const)
  ]
  return Array.head(
    Array.flatMap(
      roots,
      ([name, { seed, types }]): ReadonlyArray<Recipe> =>
        name === "effect-diagram/soak/seed" && Predicate.isNumber(seed) && Predicate.isString(types)
          ? [{ _tag: "Laws", type: types, seed, runs: RUNS }]
          : []
    )
  )
}

/** How to run a bundle's run again, by what the bundle alone says: its meta's recipe, else its laws, else its soak. */
export const recipeIn = (bundle: Observe.TraceBundle): Effect.Effect<Option.Option<Recipe>> => {
  const said = bundle.meta?.[RECIPE]
  const recorded = Option.orElse(lawsIn(bundle), () => soakIn(bundle))
  return said === undefined
    ? Effect.succeed(recorded)
    : Effect.map(Effect.option(decodeRecipe(said)), (recipe) => Option.orElse(recipe, () => recorded))
}

/** The last draw a run told of: what its wide event says. */
const drawIn = (bundle: Observe.TraceBundle): Observe.Attrs | undefined =>
  Option.getOrUndefined(Array.findLast(
    Array.flatMap(
      bundle.entries,
      ({ event }) => isWide(event) && event.unit === "draw" ? [event.fields] : []
    ),
    Predicate.isNotUndefined
  ))

const parseJson = Schema.decodeEffect(Schema.fromJsonString(Schema.Json))
const asJson = Schema.decodeUnknownEffect(Schema.toCodecJson(Schema.Json))

/** A diagram file's model and type: JSON (bare, or `{ type, model }`) or Mermaid. */
const modelIn = Effect.fnUntraced(function*(text: string, type: string) {
  if (/^\s*[[{]/.test(text)) {
    const json = yield* parseJson(text)
    return Predicate.hasProperty(json, "model") && Predicate.hasProperty(json, "type") && Predicate.isString(json.type)
      ? { type: json.type, model: yield* asJson(json.model) }
      : { type, model: json }
  }
  const read = yield* Effect.fromResult(Mermaid.read(Types.all)(text))
  return { type: read.type, model: yield* asJson(read.model) }
})

/** The draw of a file the command ran (`meta.argv`: `draw a.mmd ...`), at the width it recorded, by the file as it is. */
const fileDraw = Effect.fnUntraced(function*(bundle: Observe.TraceBundle) {
  const [verb, ...words] = String.split(`${bundle.meta?.["argv"] ?? ""}`, " ")
  const draw = drawIn(bundle)
  if (verb !== "draw" || draw === undefined) return Option.none<Recipe>()
  const fs = yield* FileSystem.FileSystem
  const files = yield* Effect.filter(words, (word) => Effect.orElseSucceed(fs.exists(word), () => false), {
    concurrency: 1
  })
  const [file] = Array.filter(files, (word) => !String.startsWith("-")(word))
  if (file === undefined) return Option.none<Recipe>()
  const { width } = draw
  return yield* Effect.option(Effect.map(
    Effect.flatMap(fs.readFileString(file), (text) => modelIn(text, `${draw["type"] ?? ""}`)),
    (read): Recipe => ({
      _tag: "Draw",
      ...read,
      ...(Predicate.isNumber(width) ? { width } : {}),
      text: "fonts"
    })
  ))
})

/** How to run a bundle's run again: by what it says (`recipeIn`), else by the file the command drew. */
export const recipeOf = Effect.fn("effect-diagram/dev/repro/recipe")(function*(bundle: Observe.TraceBundle) {
  const said = yield* recipeIn(bundle)
  return Option.isSome(said) ? said : yield* fileDraw(bundle)
})

// ── Running it ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The longest a run may take again, on the wall's clock: one that hung hangs again, and what it left open says where. */
const LONGEST = Duration.minutes(10)

/** The events a law's run keeps: each check's and each of its draws' wide events. */
const LAW_EVENTS = 1 << 18

/** What text is measured by: the fixed metrics of the tests, or the fonts the command draws with. */
const textLayer = (measured: "fixed" | "fonts" | undefined): Layer.Layer<Text.TextMetrics> =>
  measured === "fonts"
    ? Layer.orDie(Text.layerTables.pipe(Layer.provide(Text.layerFontsBuiltin)))
    : Testing.fixedText()

/** One step done to a board: a part the scene no longer has, or an edit refused, leaves the board as it was. */
const played = <M>(session: Testing.TestSession.TestSession<M>, step: Step): Effect.Effect<void> => {
  const at = (where: typeof At.Type) => (Predicate.isString(where) ? session.at(where) : Effect.succeed(where))
  return matchStep(step, {
    Press: (s) => Effect.flatMap(at(s.at), session.press),
    Drag: (s) =>
      Effect.flatMap(
        Effect.all([at(s.from), at(s.to)], { concurrency: 1 }),
        ([from, to]) => session.drag(from, to, { steps: s.steps })
      ),
    Move: (s) => Effect.flatMap(at(s.at), session.move),
    Release: (s) => Effect.flatMap(at(s.at), session.release),
    Cancel: () => session.cancel,
    Edit: (s) => Effect.andThen(Effect.ignore(session.board.edit(s.patch)), session.settle),
    Resize: (s) => session.resize(s.width),
    Frame: (s) => session.frame(s.ms),
    Undo: () => Effect.andThen(session.board.undo, session.settle),
    Redo: () => Effect.andThen(session.board.redo, session.settle)
  })
}

/** What a recipe does, on the services it is given. */
const doing = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  recipe: Recipe
): Effect.Effect<unknown, never, Text.TextMetrics> => {
  return matchRecipe(recipe, {
    Draw: (r) => Diagram.drawUnknown(diagram, r.model, { width: r.width }),
    Laws: (r) => Testing.laws(diagram, { seed: r.seed, runs: r.runs }),
    Board: (r) =>
      Effect.scoped(Effect.flatMap(
        Testing.TestSession.make(diagram)(Diagram.salvage(diagram, r.model).model, {
          width: r.width,
          replica: "repro"
        }),
        (session) => Effect.forEach(r.steps, (step) => played(session, step), { concurrency: 1, discard: true })
      ))
  })
}

/**
 * A recipe run, kept as a bundle (`Observe.layerCapture`): under the TestClock, at `at`, so what it does by the clock it
 * does alike each time. It fails only where no built-in type is named so; what the run itself does wrong is in the
 * bundle.
 */
export const capture = Effect.fn("effect-diagram/dev/repro/capture")(function*(recipe: Recipe, at: number) {
  const diagram = yield* Effect.mapError(
    Effect.fromOption(diagramOf(recipe.type)),
    () => new ReproError({ message: `no built-in type is named ${recipe.type}` })
  )
  const observed = Observe.layerCapture({
    service: "effect-diagram-repro",
    run: `rerun-${isLaws(recipe) ? `seed-${recipe.seed}` : recipe.type}`,
    meta: yield* metaOf(recipe),
    ...(isLaws(recipe) ? { mask: Observe.WIDE, capacity: LAW_EVENTS } : { mask: Observe.ALL })
  })
  // Set before the capture is made, which reads when it began.
  const clock = Layer.provideMerge(Layer.effectDiscard(TestClock.setTime(at)), TestClock.layer())
  return yield* Effect.gen(function*() {
    const late = TestClock.withLive(Effect.sleep(LONGEST))
    const ran = yield* Effect.exit(Effect.raceFirst(
      Effect.as(
        Effect.withSpan(doing(diagram, recipe), "effect-diagram/dev/rerun", { root: true, captureStackTrace: false }),
        "ran" as const
      ),
      Effect.as(late, "late" as const)
    ))
    const kept = yield* Observe.Captures
    return kept.bundle({ exit: Exit.isSuccess(ran) ? ran.value : "died" })
  }).pipe(
    // @effect-diagnostics-next-line strictEffectProvide:off -- a run's own clock, sink and text, built for it alone
    Effect.provide(
      Layer.provideMerge(Layer.merge(observed, textLayer(isLaws(recipe) ? "fixed" : recipe.text)), clock)
    )
  )
})

// ── Comparing the two ─────────────────────────────────────────────────────────────────────────────────────────────────

/** What a run came to, as its bundle says: nothing where it recorded nothing a recipe's run can be held to. */
interface Outcome {
  /** Whether it recorded anything to compare: a check, a draw or a scene. */
  readonly recorded: boolean
  readonly problems: ReadonlyArray<string>
  /** The finished scene's boxes, the last it painted; none where it kept no passes. */
  readonly boxes: ReadonlyArray<Observe.Box> | undefined
}

/** The defects a run reported, which no draw or law told of. */
const defectsOf = (bundle: Observe.TraceBundle): ReadonlyArray<string> =>
  Array.flatMap(
    bundle.entries,
    ({ event }) => isFailure(event) && event.defect ? [`defect: ${event.tag}: ${event.message}`] : []
  )

/** What a draw's wide event says went wrong, and what it drew, where that is not a box. */
const drawn = (draw: Observe.Attrs | undefined): ReadonlyArray<string> => {
  if (draw === undefined) return []
  const codes = Array.filter(String.split(`${draw["problemCodes"] ?? ""}`, ","), String.isNonEmpty)
  return [
    ...Array.map(codes, (code) => `problem: ${code}`),
    ...(draw["reason"] === undefined ? [] : [`not drawn: ${draw["reason"]}`])
  ]
}

/** What `bundle`'s run of `recipe` came to. `said` is whether a failed law is held to what it said, or to failing. */
const outcomeOf = (bundle: Observe.TraceBundle, recipe: Recipe, said: boolean): Outcome => {
  if (isLaws(recipe)) {
    const checks = Array.filter(
      checksOf(bundle),
      (c) => c.type === recipe.type && c.seed === recipe.seed && (recipe.law === undefined || c.law === recipe.law)
    )
    const failed = Array.map(
      Array.filter(checks, (c) => !c.ok),
      (c) => (said && c.message !== undefined ? `${c.law}: ${c.message}` : `${c.law}: failed`)
    )
    return { recorded: checks.length > 0, problems: Array.dedupe([...failed, ...defectsOf(bundle)]), boxes: undefined }
  }
  const draw = drawIn(bundle)
  const painted = Array.findLast(Observe.passFrames(bundle.entries), (frame) => frame.stage === Geometry.PAINT)
  const boxes = Option.getOrUndefined(painted)?.boxes
  return {
    recorded: draw !== undefined || boxes !== undefined,
    problems: Array.dedupe([...drawn(draw), ...defectsOf(bundle)]),
    boxes
  }
}

/** What running a recorded run again showed. */
export const Reproduced = Schema.Struct({
  reproduced: Schema.Boolean.annotate({
    description: "Whether what the run recorded came out again: the same problems, and the same scene."
  }),
  expectedProblems: Schema.Array(Schema.String),
  actualProblems: Schema.Array(Schema.String),
  /** The finished scenes' digests, where both runs recorded one. */
  scene: Schema.optionalKey(Schema.Struct({ expected: Schema.String, actual: Schema.String })),
  diffSummary: Schema.String
})
export type Reproduced = typeof Reproduced.Type

/** Boxes as a short name: the same for the same boxes, in whatever order they were painted. */
const digestOf = (boxes: ReadonlyArray<Observe.Box>): string =>
  Digest.ofLong(Array.join(
    Array.sort(Array.map(boxes, (b) => `${b.id} ${b.x} ${b.y} ${b.w} ${b.h}`), String.Order),
    "\n"
  ))

const listed = (label: string, problems: ReadonlyArray<string>): ReadonlyArray<string> =>
  problems.length === 0 ? [] : [`${label}: ${Array.join(problems, "; ")}`]

/**
 * Two runs of one recipe compared. A recorded run that lost events (a full recorder, or one a trigger froze) holds only
 * some of its problems, so those it has must come out again, and any more are said but are no difference.
 */
export const compare = (recipe: Recipe, was: Observe.TraceBundle, is: Observe.TraceBundle): Reproduced => {
  const said = Array.some(checksOf(was), (c) => c.message !== undefined)
  const expected = outcomeOf(was, recipe, said)
  const actual = outcomeOf(is, recipe, said)
  const partial = was.dropped > 0 || was.meta?.["triggerReason"] !== undefined
  const missing = Array.difference(expected.problems, actual.problems)
  const more = Array.difference(actual.problems, expected.problems)
  const problems = { expectedProblems: expected.problems, actualProblems: actual.problems }
  if (!expected.recorded) {
    return { reproduced: false, ...problems, diffSummary: `the recorded run holds no ${nounOf(recipe)} to compare` }
  }
  const moved = expected.boxes === undefined || actual.boxes === undefined
    ? undefined
    : Observe.geometryDiff(expected.boxes, actual.boxes)
  const still = moved === undefined || moved.moved.length + moved.added.length + moved.removed.length === 0
  return {
    reproduced: missing.length === 0 && (partial || more.length === 0) && still && actual.recorded,
    ...problems,
    ...(expected.boxes === undefined || actual.boxes === undefined
      ? {}
      : { scene: { expected: digestOf(expected.boxes), actual: digestOf(actual.boxes) } }),
    diffSummary: Array.join([
      ...(missing.length + more.length === 0
        ? [
          expected.problems.length === 0
            ? "no problems in either"
            : `the same problems: ${Array.join(expected.problems, "; ")}`
        ]
        : []),
      ...listed("recorded, and not now", missing),
      ...listed(partial ? "now, and not in what the recorded run kept" : "now, and not recorded", more),
      ...(moved === undefined ? [] : [`boxes: ${moved.summary}`])
    ], "\n")
  }
}

/** What a recipe's run is compared by, as a message says it. */
const nounOf: (recipe: Recipe) => string = /*#__PURE__*/ matchRecipe({
  Draw: () => "draw",
  Laws: () => "law's check",
  Board: () => "draw"
})

/** A run run again: what that showed, what was run, and the fresh run's bundle. */
export const rerunRepro = Effect.fn("effect-diagram/dev/repro/rerun")(
  function*(recorded: Observe.TraceBundle, recipe: Recipe) {
    const fresh = yield* capture(recipe, recorded.started)
    return { ...compare(recipe, recorded, fresh), recipe, fresh }
  }
)
