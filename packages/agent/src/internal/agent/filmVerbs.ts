/**
 * The motion tools, each a request and an answer as the other verbs are: `cast` (the characters served: every type
 * is one, with its state's and script's JSON Schemas, its facts and its poses), `film_plan` (a film in; its lines'
 * moments, contacts and spans on their frames, and its Problems, out) and `film_sheet` (a line's key states as stills
 * on a contact sheet). A film's mistakes are never failures: each is a Problem at its place in the film written.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Film from "@effect-diagram/motion/Film"
import * as Script from "@effect-diagram/motion/Script"
import type * as Stage from "@effect-diagram/motion/Stage"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Rational from "effect/Rational"
import * as Schema from "effect/Schema"
import type * as SchemaAST from "effect/SchemaAST"
import * as String from "effect/String"
import { film, type FilmLine, type PlannedFilm } from "./film.ts"
import type {
  CastParams,
  CastResult,
  Character,
  FilmPlanParams,
  FilmPlanResult,
  FilmShape,
  FilmSheetParams,
  FilmSheetResult,
  Still
} from "./filmTypes.ts"
import { encoded, errors } from "./read.ts"
import { write } from "./verbs.ts"

/**
 * The loop an agent is told to follow to film: `cast`'s advice, and the motion skill's.
 * @stability unstable
 */
export const motionInstructions = `Film diagrams and characters with effect-diagram:
1. cast lists the characters: every type served is one. cast with a type gives its state's JSON Schema, its
script's JSON Schema (the facts it understands), its poses and an example first state.
2. Write the film as JSON: its cast (each line a type, its first state and its script), the stage it plays on (the
page's parts as boxes, by id), and the page's scroll and a camera if it needs them.
3. film_plan plans it: each line's moments, contacts and spans on their frames, and every mistake as a problem at
its place in the film (/cast/0/script/entries/2). Its frames are checked too: text they show too small to read, or
cut by the frame's edge, is a warning at its line, saying the frames. Problems are data, never errors: fix the entry
and plan again.
4. film_sheet draws a line's key states as stills on a contact sheet: look at it before the film is recorded.
A fact says what is true from then on, never how to move: the actor's manner moves it. A fact's time (at, in ms)
pins one moment of its move (a press's contact, a hop's landing) to the first frame at or after it; a fact with no
time follows the one before, once its move is done.`

/** The members of a union of Schemas that are objects. */
const objectsOf = (ast: SchemaAST.AST): ReadonlyArray<SchemaAST.Objects> =>
  ast._tag === "Union" ? Array.flatMap(ast.types, objectsOf) : ast._tag === "Objects" ? [ast] : []

/** The strings a Schema is one of: a literal, or a union of them. */
const literals = (ast: SchemaAST.AST): ReadonlyArray<string> =>
  ast._tag === "Literal" && typeof ast.literal === "string"
    ? [ast.literal]
    : ast._tag === "Union"
    ? Array.flatMap(ast.types, literals)
    : []

/** The strings an object's field is one of. */
const fieldOf = (o: SchemaAST.Objects, key: string): ReadonlyArray<string> =>
  Option.match(Array.findFirst(o.propertySignatures, (p) => p.name === key), {
    onNone: () => [],
    onSome: (p) => literals(p.type)
  })

/** The facts a Schema names, by tag. */
const tagsOf = (facts: Schema.Top): ReadonlyArray<string> =>
  Array.dedupe(Array.flatMap(objectsOf(facts.ast), (o) => fieldOf(o, "_tag")))

/** The pose names a Schema of facts gives its `Posed` fact: none where any name is taken. */
const posesOf = (facts: Schema.Top): ReadonlyArray<string> =>
  Array.dedupe(
    Array.flatMap(
      objectsOf(facts.ast),
      (o: SchemaAST.Objects) => (Array.contains(fieldOf(o, "_tag"), "Posed") ? fieldOf(o, "name") : [])
    )
  )

/** Whether a type moves by a motion of its own (`Diagram.moving`), rather than by patches to its model. */
const isMoving = (d: Diagram.Any): boolean => Predicate.hasProperty(d, "motion") && d.motion !== undefined

/** The facts a type takes, as a script's: its motion's, or a plain type's one fact, a patch to its model. */
const factsOf = (d: Diagram.Any): Schema.Top => (isMoving(d) ? Diagram.actor(d).facts : Script.Patched)

/** A type's script as JSON Schema: the entries the planner reads, their facts the ones the type takes. */
const scriptOf = (d: Diagram.Any) =>
  Schema.toJsonSchemaDocument(isMoving(d) ? Script.schema(Diagram.actor(d).facts) : Script.schema(Script.Patched))

/** A type as a character, as `cast` lists it: its use, whether it moves by its own manner, its facts and poses. */
export const characterOf = (d: Diagram.Any): Character => {
  const facts = factsOf(d)
  return { type: d.name, use: d.guide.use, moving: isMoving(d), facts: tagsOf(facts), poses: posesOf(facts) }
}

/** A character in full, as `cast` with its type gives it: its state's and script's JSON Schemas, a first state. */
export const characterInFull = (d: Diagram.Any): Extract<CastResult, { readonly _tag: "Character" }> => ({
  _tag: "Character",
  ...characterOf(d),
  state: Diagram.toJsonSchema(d),
  script: scriptOf(d),
  first: encoded(d, d.guide.example),
  advice: motionInstructions
})

/**
 * `cast`: the characters served; with a type, its state's and script's JSON Schemas and an example first state.
 * @stability unstable
 */
export const cast: (params: CastParams) => Effect.Effect<CastResult> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Agent/cast"
)(function*(params) {
  const all = Array.map(yield* Diagram.Types, Diagram.typeOf)
  const characters = Array.map(all, characterOf)
  if (params.type === undefined) return { _tag: "Cast", cast: characters, advice: motionInstructions }
  const name = params.type
  return Option.match(Array.findFirst(all, (d) => d.name === name), {
    onNone: (): CastResult => ({ _tag: "Cast", cast: characters, advice: `No type here is named ${name}: pick one.` }),
    onSome: characterInFull
  })
})

/** A rate as an agent writes one: a whole number, or a ratio (`30000/1001`). */
const rateText = (rate: Rational.Rational): string =>
  rate.denominator === 1n ? `${rate.numerator}` : Rational.format(rate)

/** A film's size, rate, length and frames. */
const shapeOf = (film: Film.Film<unknown>): FilmShape => ({
  width: film.width,
  height: film.height,
  rate: rateText(film.rate),
  duration: film.duration,
  frames: Film.length(film)
})

/** The film in one line: its lines, its length and frames, and its problems. */
const summaryOf = (planned: PlannedFilm, shape: FilmShape): string =>
  `${planned.lines.length} lines, ${Duration.toMillis(shape.duration) / 1000} s at ${shape.rate} fps (${shape.frames}` +
  ` frames): ${errors(planned.problems)}`

/**
 * `film_plan`: a film planned; each line's moments, contacts and spans, and every Problem at its place.
 * @stability unstable
 */
export const filmPlan: (params: FilmPlanParams) => Effect.Effect<FilmPlanResult, never, Text.TextMetrics> =
  /*#__PURE__*/ Effect.fn("effect-diagram/Agent/film_plan")(function*(params) {
    const planned = yield* film(params.film)
    const shape = shapeOf(planned.film)
    return {
      problems: planned.problems,
      summary: summaryOf(planned, shape),
      film: shape,
      lines: Array.map(planned.lines, ({ keys: _, ...line }) => line)
    }
  })

/** The most stills a sheet shows. */
const MOST = 32
/** Room round what the stills show, and between two stills, in px. */
const [MARGIN, GAP] = [16, 24]

/** The frame that first shows a time: the first at or after it. */
const frameOf = (rate: Rational.Rational, ms: number): Script.Frame =>
  Script.Frame.make(
    Math.max(
      0,
      Math.ceil((ms * globalThis.Number(rate.numerator)) / (1000 * globalThis.Number(rate.denominator)) - 1e-6)
    )
  )

/** The box round boxes; none (all zero) for none. */
const union = (boxes: ReadonlyArray<Stage.Box>): Stage.Box => {
  const drawn = Array.filter(boxes, (b) => b.width > 0 || b.height > 0)
  if (!Array.isReadonlyArrayNonEmpty(drawn)) return { x: 0, y: 0, width: 0, height: 0 }
  const [x, y] = [
    Array.min(Array.map(drawn, (b) => b.x), Number.Order),
    Array.min(Array.map(drawn, (b) => b.y), Number.Order)
  ]
  const right = Array.max(Array.map(drawn, (b) => b.x + b.width), Number.Order)
  const bottom = Array.max(Array.map(drawn, (b) => b.y + b.height), Number.Order)
  return { x, y, width: right - x, height: bottom - y }
}

const within = (box: Stage.Box, crop: Stage.Box): boolean =>
  box.x >= crop.x && box.y >= crop.y && box.x + box.width <= crop.x + crop.width &&
  box.y + box.height <= crop.y + crop.height

/** The stage's parts inside the crop, outlined faintly: where the stills stand. */
const outlines = (stage: Stage.Snapshot, crop: Stage.Box): ReadonlyArray<Scene.Mark> =>
  Array.flatMap(
    Array.fromIterable(HashMap.toEntries(stage.parts)),
    ([part, shape]): ReadonlyArray<Scene.Mark> =>
      within(shape.box, crop)
        ? [{
          _tag: "Rect",
          id: `stage/${part}`,
          role: "decoration",
          label: part,
          ...shape.box,
          paint: { fill: "none", stroke: "#94a3b8", strokeWidth: 1, dash: [4, 3] }
        }]
        : []
  )

/**
 * Stills side by side in rows, each cut to the box round what every still draws (and the parts the line's moves
 * name), over the stage's parts: so a still's place in its frame is the actor's place on the page.
 */
const sheetOf = (
  scenes: Array.NonEmptyReadonlyArray<Scene.Scene>,
  options: { readonly columns: number; readonly stage: Stage.Snapshot; readonly named: ReadonlyArray<Stage.Box> }
): Scene.Scene => {
  const shown = union([...Array.map(scenes, Scene.extent), ...options.named])
  const first = Array.headNonEmpty(scenes)
  const crop = shown.width > 0 || shown.height > 0
    ? { x: shown.x - MARGIN, y: shown.y - MARGIN, width: shown.width + 2 * MARGIN, height: shown.height + 2 * MARGIN }
    : { x: 0, y: 0, width: first.width, height: first.height }
  const under = outlines(options.stage, crop)
  const columns = Math.min(options.columns, scenes.length)
  const rows = Math.ceil(scenes.length / columns)
  const sheet: Scene.Scene = {
    ...Scene.empty(columns * crop.width + (columns - 1) * GAP, rows * crop.height + (rows - 1) * GAP),
    title: first.title,
    description: first.description
  }
  return Array.reduce(scenes, sheet, (host, scene, i) => {
    const [x, y] = [(i % columns) * (crop.width + GAP), Math.floor(i / columns) * (crop.height + GAP)]
    const still = { ...scene, marks: [...under, ...scene.marks] }
    return Scene.place(host, still, { id: `still-${i}`, transform: [1, 0, 0, 1, x - crop.x, y - crop.y] })
  })
}

/** The line a sheet draws: the one named, else the cast's first. */
const lineOf = (planned: PlannedFilm, name: string | undefined): Option.Option<FilmLine> =>
  Array.findFirst(planned.lines, (l) => (name === undefined ? String.startsWith("/cast/")(l.at) : l.name === name))

/** A line's stills: where it starts, then each key of its moves, at most `MOST`. */
const stillsOf = (line: FilmLine, rate: Rational.Rational): ReadonlyArray<Still> =>
  Array.take(
    [
      { time: Duration.zero, frame: frameOf(rate, 0) },
      ...Array.map(line.keys, (k): Still => ({
        time: k.time,
        frame: frameOf(rate, Duration.toMillis(k.time)),
        ...Option.match(k.name, { onNone: () => ({}), onSome: (name) => ({ name }) }),
        fact: k.fact
      }))
    ],
    MOST
  )

/**
 * `film_sheet`: a line's key states as stills on a contact sheet, PNG where the host draws PNGs, else SVG.
 * @stability unstable
 */
export const filmSheet: (
  params: FilmSheetParams
) => Effect.Effect<FilmSheetResult, never, Text.TextMetrics | Text.Fonts> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Agent/film_sheet"
)(function*(params) {
  const planned = yield* film(params.film)
  const found = lineOf(planned, params.line)
  const drawn = Option.flatMap(found, (l) => Array.findFirst(planned.film.cast, (c) => c.name === l.name))
  if (Option.isNone(found) || Option.isNone(drawn)) {
    const missing = Problem.make(
      "dangling-ref",
      params.line === undefined ? "/film/cast" : "/line",
      params.line === undefined ? "the film has no line to draw" : `no line of the cast is named ${params.line}`
    )
    const problems = [...planned.problems, missing]
    return { _tag: "Refused", problems, words: errors(problems) }
  }
  const line = found.value
  const stills = stillsOf(line, planned.film.rate)
  const more = line.keys.length + 1 - stills.length
  const scenes = yield* Effect.forEach(stills, (s) => drawn.value.scene(Duration.toMillis(s.time)), { concurrency: 1 })
  const named = Array.flatMap(line.spans, (s) =>
    s.part === undefined
      ? []
      : Option.match(HashMap.get(planned.stage.parts, s.part), { onNone: () => [], onSome: (shape) => [shape.box] }))
  const sheet = Array.isReadonlyArrayNonEmpty(scenes)
    ? sheetOf(scenes, { columns: params.columns ?? Math.ceil(Math.sqrt(scenes.length)), stage: planned.stage, named })
    : Scene.empty(0, 0)
  const written = yield* write(sheet, params.as ?? "png", { scheme: params.scheme })
  const cut = more > 0
    ? [Problem.make("omitted", "/line", `the sheet shows the first ${stills.length} of ${stills.length + more} stills`)]
    : []
  const base = { problems: [...planned.problems, ...cut, ...written.problems], line: line.name, stills }
  return written._tag === "Png"
    ? { _tag: "Png", ...base, png: written.png }
    : written._tag === "Svg"
    ? { _tag: "Svg", ...base, svg: written.svg }
    : { _tag: "Refused", problems: base.problems, words: errors(base.problems) }
})
