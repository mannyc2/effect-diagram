/**
 * The motion tools, each a request and an answer as the other verbs are: `cast` (the characters served: every type
 * is one, with its state's and script's JSON Schemas, its facts and its poses), `film_plan` (a film in; its lines'
 * moments, contacts and spans on their frames, and its Problems, out) and `film_sheet` (a line's key states as stills
 * on a contact sheet). A film's mistakes are never failures: each is a Problem at its place in the film written.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Film from "@effect-diagram/motion/Film"
import type * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Rational from "effect/Rational"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as String from "effect/String"
import { film } from "./film.ts"
import {
  CastParams,
  CastResult,
  type Character,
  FilmPlanParams,
  FilmPlanResult,
  FilmSheetParams,
  FilmSheetResult,
  type Still
} from "./filmTypes.ts"
import { encoded } from "./read.ts"
import { verb } from "./verb.ts"
import { isRefused, write } from "./verbs.ts"

/**
 * The loop an agent is told to follow to film: `cast`'s advice, and the motion skill's.
 * @stability unstable
 */
export const motionInstructions = `Film diagrams and characters with effect-diagram:
1. cast lists the characters: every type served is one. cast with a type gives its state's JSON Schema, its
script's JSON Schema (the facts it understands), its poses and an example first state.
2. Write the film as JSON: its cast (each line a type, its first state and its script), the page it plays on (its
parts as boxes, by id), and the page's scroll and a camera if it needs them.
3. film_plan plans it: each line's moments, contacts and spans on their frames, and every mistake as a problem at
its place in the film (/cast/0/script/entries/2). Its frames are checked too: text they show too small to read, or
cut by the frame's edge, is a warning at its line, saying the frames. Problems are data, never errors: fix the entry
and plan again.
4. film_sheet draws a line's key states as stills on a contact sheet: look at it before the film is recorded.
A fact says what is true from then on, never how to move: the actor's manner moves it. A fact's time (at, in ms)
pins one moment of its move (a press's contact, a hop's landing) to the first frame at or after it; a fact with no
time follows the one before, once its move is done.`

/** The members of a union of Schemas, a member that is a union opened too. */
const membersOf = (ast: SchemaAST.AST): ReadonlyArray<SchemaAST.AST> =>
  SchemaAST.isUnion(ast) ? Array.flatMap(ast.types, membersOf) : [ast]

/** The strings a field of a fact's Schema is one of; none where it takes any. */
const namesIn = (fact: SchemaAST.AST, field: string): ReadonlyArray<string> =>
  Array.flatMap(
    SchemaAST.isObjects(fact) ? fact.propertySignatures : [],
    ({ name, type }) =>
      Array.flatMap(name === field ? membersOf(type) : [], (t) =>
        SchemaAST.isLiteral(t) && Predicate.isString(t.literal) ? [t.literal] : [])
  )

/** Whether a type moves by a motion of its own (`Diagram.moving`), rather than by patches to its model. */
const isMoving = (d: Diagram.Any): boolean => Predicate.hasProperty(d, "motion") && d.motion !== undefined

/** The facts a type takes, as a script's: its motion's, or a plain type's one fact, a patch to its model. */
const factsOf = (d: Diagram.Any): Schema.Codec<unknown, unknown> =>
  isMoving(d) ? Diagram.actor(d).facts : Script.Patched

/** A type as a character, as `cast` lists it: its use, whether it moves by its own manner, its facts and poses. */
export const characterOf = (d: Diagram.Any): Character => {
  const facts = membersOf(factsOf(d).ast)
  const posed = Array.filter(facts, (f) => namesIn(f, "_tag").includes("Posed"))
  return {
    type: d.name,
    use: d.guide.use,
    moving: isMoving(d),
    facts: Array.dedupe(Array.flatMap(facts, (f) => namesIn(f, "_tag"))),
    poses: Array.dedupe(Array.flatMap(posed, (f) => namesIn(f, "name")))
  }
}

/** A character in full, as `cast` with its type gives it: its state's and script's JSON Schemas, a first state. */
export const characterInFull = (d: Diagram.Any): Extract<CastResult, { readonly _tag: "Character" }> => ({
  _tag: "Character",
  ...characterOf(d),
  state: Diagram.toJsonSchema(d),
  script: Schema.toJsonSchemaDocument(Script.schema(factsOf(d))),
  first: encoded(d, d.guide.example),
  advice: motionInstructions
})

/**
 * `cast`: the characters served; with a type, its state's and script's JSON Schemas and an example first state.
 * @stability unstable
 */
export const cast = /*#__PURE__*/ verb({
  verb: "cast",
  description:
    "The characters: every type served is one. With a type, its state's and script's JSON Schemas, facts and poses.",
  params: CastParams,
  result: CastResult,
  refused: (problems) => ({ _tag: "Refused", problems, advice: Problem.summary(problems) }),
  run: /*#__PURE__*/ Effect.fnUntraced(function*(params) {
    const served = yield* Diagram.Types
    const characters = Array.map(served, (t) => characterOf(Diagram.typeOf(t)))
    if (params.type === undefined) return { _tag: "Cast", cast: characters, advice: motionInstructions }
    const name = params.type
    return Option.match(Diagram.byName(served, name), {
      onNone: (): CastResult => ({
        _tag: "Cast",
        cast: characters,
        advice: `No type here is named ${name}: pick one.`
      }),
      onSome: characterInFull
    })
  })
})

/** A rate as an agent writes one: a whole number, or a ratio (`30000/1001`). */
const rateText = (rate: Rational.Rational): string =>
  rate.denominator === 1n ? `${rate.numerator}` : Rational.format(rate)

/**
 * `film_plan`: a film planned; each line's moments, contacts and spans, and every Problem at its place.
 * @stability unstable
 */
export const filmPlan = /*#__PURE__*/ verb({
  verb: "film_plan",
  description:
    "Plans a film written as JSON: each line's moments, contacts and spans on their frames, and its problems.",
  params: FilmPlanParams,
  result: FilmPlanResult,
  refused: (problems) => ({ problems, summary: Problem.summary(problems), lines: [] }),
  run: /*#__PURE__*/ Effect.fnUntraced(function*(params) {
    const { film: made, lines, problems } = yield* film(params.film)
    const { duration, height, width } = made
    const shape = { width, height, rate: rateText(made.rate), duration, frames: Film.length(made) }
    return {
      problems,
      summary:
        `${lines.length} lines, ${Duration.toSeconds(duration)} s at ${shape.rate} fps (${shape.frames} frames): ` +
        Problem.summary(problems),
      film: shape,
      lines: Array.map(lines, ({ keys: _, ...line }) => line)
    }
  })
})

/** The most stills a sheet shows. */
const MOST = 32
/** Room round what the stills show, and between two stills, in px. */
const MARGIN = 16
const GAP = 24

/** The page's parts inside the crop, outlined faintly: where the stills stand. */
const outlines = (page: Page.Snapshot, crop: Page.Box): ReadonlyArray<Scene.Mark> =>
  Array.flatMap(
    HashMap.toEntries(page.parts),
    ([part, { box }]): ReadonlyArray<Scene.Mark> =>
      box.x >= crop.x && box.y >= crop.y && box.x + box.width <= crop.x + crop.width &&
        box.y + box.height <= crop.y + crop.height
        ? [{
          _tag: "Rect",
          id: `page/${part}`,
          role: "decoration",
          label: part,
          ...box,
          paint: { fill: "none", stroke: "#94a3b8", strokeWidth: 1, dash: [4, 3] }
        }]
        : []
  )

/**
 * Stills side by side in rows, each cut to the box round what every still draws (and the parts the line's moves
 * name), over the page's parts: so a still's place in its frame is the actor's place on the page.
 */
const sheetOf = (
  scenes: Array.NonEmptyReadonlyArray<Scene.Scene>,
  options: { readonly columns: number; readonly page: Page.Snapshot; readonly named: ReadonlyArray<Page.Box> }
): Scene.Scene => {
  const first = Array.headNonEmpty(scenes)
  const shown = Array.filter([...Array.map(scenes, Scene.extent), ...options.named], (b) => b.width > 0 || b.height > 0)
  const crop = Geometry.inflate(
    Geometry.union(shown) ??
      { x: MARGIN, y: MARGIN, width: first.width - 2 * MARGIN, height: first.height - 2 * MARGIN },
    MARGIN
  )
  const under = outlines(options.page, crop)
  const columns = Math.min(options.columns, scenes.length)
  const rows = Math.ceil(scenes.length / columns)
  const sheet: Scene.Scene = {
    ...Scene.empty(columns * crop.width + (columns - 1) * GAP, rows * crop.height + (rows - 1) * GAP),
    title: first.title,
    description: first.description
  }
  return Array.reduce(scenes, sheet, (host, scene, i) => {
    const x = (i % columns) * (crop.width + GAP)
    const y = Math.floor(i / columns) * (crop.height + GAP)
    const still = { ...scene, marks: [...under, ...scene.marks] }
    return Scene.place(host, still, { id: `still-${i}`, transform: [1, 0, 0, 1, x - crop.x, y - crop.y] })
  })
}

/**
 * `film_sheet`: a line's key states as stills on a contact sheet, PNG where the host draws PNGs, else SVG.
 * @stability unstable
 */
export const filmSheet = /*#__PURE__*/ verb({
  verb: "film_sheet",
  description: "Draws a line of a film as stills of its key states on a contact sheet: a PNG to look at, or SVG.",
  params: FilmSheetParams,
  result: FilmSheetResult,
  pictured: true,
  refused: (problems) => ({ _tag: "Refused", problems, words: Problem.summary(problems) }),
  run: /*#__PURE__*/ Effect.fnUntraced(function*(params) {
    const planned = yield* film(params.film)
    // The line named, else the cast's first.
    const line = Option.getOrUndefined(
      Array.findFirst(
        planned.lines,
        (l) => params.line === undefined ? String.startsWith("/cast/")(l.at) : l.name === params.line
      )
    )
    const drawn = Array.findFirst(planned.film.cast, (c) => c.name === line?.name)
    if (line === undefined || Option.isNone(drawn)) {
      const none = params.line === undefined
        ? Problem.make("dangling-ref", "/film/cast", "the film has no line to draw")
        : Problem.make("dangling-ref", "/line", `no line of the cast is named ${params.line}`)
      return yield* Problem.invalid([...planned.problems, none])
    }
    const { rate } = planned.film
    // Where the line starts, then each key of its moves.
    const all: ReadonlyArray<Still> = [
      { time: Duration.zero, frame: Film.indexOf(rate, 0) },
      ...Array.map(line.keys, ({ fact, name, time }): Still => ({
        time,
        frame: Film.indexOf(rate, time),
        ...Option.match(name, { onNone: () => ({}), onSome: (name) => ({ name }) }),
        fact
      }))
    ]
    const stills = Array.take(all, MOST)
    const scenes = yield* Effect.forEach(stills, (s) => drawn.value.scene(Duration.toMillis(s.time)), {
      concurrency: 1
    })
    const named = Array.flatMap(
      line.spans,
      ({ part }) =>
        Option.match(HashMap.get(planned.page.parts, part ?? ""), { onNone: () => [], onSome: (shape) => [shape.box] })
    )
    const sheet = Array.isReadonlyArrayNonEmpty(scenes)
      ? sheetOf(scenes, { columns: params.columns ?? Math.ceil(Math.sqrt(scenes.length)), page: planned.page, named })
      : Scene.empty(0, 0)
    const written = yield* write(sheet, params.as ?? "png", { scheme: params.scheme })
    const cut = all.length > stills.length
      ? [Problem.make("omitted", "/line", `the sheet shows the first ${stills.length} of ${all.length} stills`)]
      : []
    const problems = [...planned.problems, ...cut, ...written.problems]
    if (isRefused(written)) return yield* Problem.invalid(problems)
    return { line: line.name, stills, ...written, problems }
  })
})
