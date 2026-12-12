/**
 * A film written as data, planned (DESIGN-3 §5, §16): each line of its cast an actor of a type served
 * (`Diagram.actor`), its script read against the facts that type understands and planned on the stage the film names,
 * at its rate; then the page's scroll, and the camera, which watches the cast and rides the scroll. Every mistake is
 * a Problem at its place in the film, never a failure: a line whose type isn't served is left out, a first state is
 * salvaged, and an entry that doesn't read is left out of its script. The film the lines make is what `film_sheet`
 * draws stills of and the CLI's `film` command records; its frames are audited as a timeline's are (`Motion.audit`),
 * and what they show (text too small to read, or cut by the frame) is among its Problems, at the line that draws it.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Film from "@effect-diagram/motion/Film"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Script from "@effect-diagram/motion/Script"
import * as Stage from "@effect-diagram/motion/Stage"
import * as View from "@effect-diagram/motion/View"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Rational from "effect/Rational"
import * as Result from "effect/Result"
import type * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import type {
  FilmCamera,
  FilmEntry,
  FilmInput,
  FilmMember,
  FilmPlate,
  FilmRate,
  FilmScript,
  FilmScroll,
  FilmStage,
  PlannedLine
} from "./filmTypes.ts"

/** Where a line's facts came from: the line's fact `i` is the entry `entries[i]` of the script at `at`. */
interface Source {
  readonly at: string
  readonly entries: ReadonlyArray<number>
}

/**
 * A key of a line on its time, its fact at the entry it came from: what a contact sheet shows.
 * @stability unstable
 */
export interface FilmKey {
  readonly time: Duration.Duration
  readonly name: Option.Option<string>
  readonly fact: number
}

/**
 * A line of the film as planned (`film_plan`'s answer has each), each fact at the entry it came from, and its keys.
 * @stability unstable
 */
export interface FilmLine extends PlannedLine {
  readonly keys: ReadonlyArray<FilmKey>
}

/**
 * A film planned: the film its lines make (what a host records), each line as planned, and every Problem in it, each
 * at its place in the film written.
 * @stability unstable
 */
export interface PlannedFilm {
  readonly film: Film.Film<Text.TextMetrics>
  readonly lines: ReadonlyArray<FilmLine>
  readonly problems: ReadonlyArray<Problem.Problem>
  /** The stage the lines were planned on: the film's, or an empty page the frame's size. */
  readonly stage: Stage.Snapshot
}

/** The rate a film is planned at when it names none: the library's. */
const SIXTY = /*#__PURE__*/ Rational.makeUnsafe(60n, 1n)

/** A film's rate, exact: a number as the nearest ratio, a ratio as it is. */
export const rateOf = (rate: FilmRate | undefined): Rational.Rational =>
  rate === undefined
    ? SIXTY
    : typeof rate === "number"
    ? Option.getOrElse(Rational.fromNumber(rate), () => SIXTY)
    : rate

/** A path in the film written, given the path a reader reported inside one of its parts. */
const under = (place: string, at: string): string => (at === "" ? place : `${place}${at}`)

/** A Problem moved to its place in the film: `to` maps its pointer, and each related one. */
const placed = (to: (at: string) => string) => (p: Problem.Problem): Problem.Problem => ({
  ...p,
  at: to(p.at),
  ...(p.related === undefined ? {} : { related: Array.map(p.related, to) })
})

const INDEXED = /^\/(\d+)(.*)$/

/** Where `Script.decode` reports a one-entry script's entry. */
const ENTRY = /^\/entries\/0/

/** A planner's pointer (`/2`, the line's third fact) at the entry its fact came from; others under the line. */
const fromPlan = (source: Source, line: string) => (at: string): string => {
  const found = INDEXED.exec(at)
  const entry = found === null ? undefined : source.entries[globalThis.Number(found[1])]
  return found === null || entry === undefined ? under(line, at) : `${source.at}/${entry}${found[2] ?? ""}`
}

/** The entry a line's fact came from. */
const entryOf = (source: Source, fact: number): number => source.entries[fact] ?? fact

/** An entry as `Script.decode` reads it: only the keys it has. */
const entryJson = (entry: FilmEntry) => ({
  ...(entry.at === undefined ? {} : { at: entry.at }),
  ...(entry.word === undefined ? {} : { word: entry.word }),
  fact: entry.fact
})

/**
 * A script's entries read against an actor's facts one at a time: the script of those that read, where each came
 * from, and the Problems of those that don't, at their place in the film.
 */
const readScript = <F>(facts: Schema.Codec<F, unknown>, script: FilmScript | undefined, at: string) => {
  const decode = Script.decode(facts)
  const [kept, entries, problems] = [
    Array.empty<number>(),
    Array.empty<Script.Entry<F>>(),
    Array.empty<Problem.Problem>()
  ]
  Array.forEach(script?.entries ?? [], (entry, i) => {
    const one = decode({ entries: [entryJson(entry)] })
    if (Result.isSuccess(one)) {
      kept.push(i)
      entries.push(...one.success.entries)
    } else {
      problems.push(...Array.map(one.failure, placed((p) => `${at}/${i}${String.replace(p, ENTRY, "")}`)))
    }
  })
  const source: Source = { at, entries: kept }
  return { script: Script.make(entries), source, problems }
}

/** A line of the cast, read: its actor, its first state and its script. */
interface Member {
  readonly at: string
  readonly name: string
  readonly type: string
  readonly actor: Script.Actor<unknown, Script.Fact, Text.TextMetrics>
  readonly first: unknown
  readonly script: Script.Script<Script.Fact>
  readonly source: Source
  readonly offset: Stage.Point | undefined
  readonly fixed: boolean
}

/** A name not yet taken: the one asked for, else the first of `name-2`, `name-3`… free. */
const freeName = (taken: Set<string>, name: string): string => {
  let candidate = name
  for (let n = 2; taken.has(candidate); n++) candidate = `${name}-${n}`
  taken.add(candidate)
  return candidate
}

/** A line of the cast read against the types served, or the Problems that kept it out. */
const readMember = (served: ReadonlyArray<Diagram.Any>, taken: Set<string>) =>
(
  member: FilmMember,
  k: number
): { readonly member: Option.Option<Member>; readonly problems: ReadonlyArray<Problem.Problem> } => {
  const at = `/cast/${k}`
  const found = Array.findFirst(served, (d) => d.name === member.type)
  if (Option.isNone(found)) {
    const names = Array.join(Array.map(served, (d) => d.name), ", ")
    const message = `no type here is named ${member.type}; served: ${names}`
    return {
      member: Option.none(),
      problems: [Problem.make("unsupported", `${at}/type`, message, { severity: "error" })]
    }
  }
  const d = found.value
  const actor: Script.Actor<unknown, Script.Fact, Text.TextMetrics> = Diagram.actor(
    d,
    member.width === undefined ? undefined : { width: member.width }
  )
  const first = member.first === undefined
    ? { model: d.guide.example, problems: [] }
    : Diagram.salvage(d)(member.first)
  const wanted = member.name ?? d.name
  const name = freeName(taken, wanted)
  const renamed = name === wanted || member.name === undefined
    ? []
    : [Problem.make("duplicate-id", `${at}/name`, `another line is named ${wanted}: this one is ${name}`)]
  const script = readScript(actor.facts, member.script, `${at}/script/entries`)
  return {
    member: Option.some({
      at,
      name,
      type: d.name,
      actor,
      first: first.model,
      script: script.script,
      source: script.source,
      offset: member.at,
      fixed: member.fixed === true
    }),
    problems: [...Array.map(first.problems, placed((p) => under(`${at}/first`, p))), ...renamed, ...script.problems]
  }
}

/** The frame's size: the film's, else the stage's view's, else the largest first drawing's. */
const sizeOf = /*#__PURE__*/ Effect.fnUntraced(function*(input: FilmInput, members: ReadonlyArray<Member>) {
  if (input.width !== undefined && input.height !== undefined) return { width: input.width, height: input.height }
  if (input.stage !== undefined) {
    return { width: input.width ?? input.stage.view.width, height: input.height ?? input.stage.view.height }
  }
  const drawn = yield* Effect.forEach(members, (m) =>
    Effect.map(m.actor.draw(m.first), (scene) => ({
      width: (m.offset?.x ?? 0) + scene.width,
      height: (m.offset?.y ?? 0) + scene.height
    })), { concurrency: 1 })
  const most = (pick: (s: Size) => number) => Math.max(1, Number.ReducerMax.combineAll(Array.map(drawn, pick)))
  return { width: input.width ?? most((s) => s.width), height: input.height ?? most((s) => s.height) }
})

/** Whether a stage's parts are a `Stage.Snapshot`'s `[id, shape]` pairs rather than a record. */
const isPairs = (parts: FilmStage["parts"]): parts is Extract<FilmStage["parts"], ReadonlyArray<unknown>> =>
  Array.isArray(parts)

/** The stage a film names, as a snapshot; an empty page the frame's size when it names none. */
const snapshotOf = (stage: FilmStage | undefined, size: Size): Stage.Snapshot => {
  if (stage === undefined) {
    return { parts: HashMap.empty<string, Stage.Shape>(), surfaces: [], view: { x: 0, y: 0, ...size } }
  }
  const { parts, view } = stage
  const snapshot: Stage.Snapshot = isPairs(parts)
    ? { parts: HashMap.fromIterable(parts), surfaces: [], view }
    : Stage.snapshotOf(parts, view)
  return { ...snapshot, surfaces: stage.surfaces ?? Stage.tops(snapshot.parts) }
}

/** A point moved by an offset. */
const moved = (p: Stage.Point, by: Stage.Point): Stage.Point => ({ x: p.x + by.x, y: p.y + by.y })

/** A line as one of the film's cast, under its name, its drawing and points moved to where it is on the page. */
const castOf = <S>(line: Script.Line<S, Text.TextMetrics>, m: Member): Film.Cast<Text.TextMetrics> => {
  const cast = Film.cast(line, m.name, { fixed: m.fixed })
  const by = m.offset
  if (by === undefined || (by.x === 0 && by.y === 0)) return cast
  const point = <A extends { readonly point?: Stage.Point | undefined }>(a: A): A =>
    a.point === undefined ? a : { ...a, point: moved(a.point, by) }
  return {
    ...cast,
    moments: Array.map(cast.moments, point),
    contacts: Array.map(cast.contacts, point),
    scene: (t) => Effect.map(cast.scene(t), (scene) => Scene.translate(scene, by)),
    point: (t, name) => Effect.map(cast.point(t, name), Option.map((p) => moved(p, by)))
  }
}

/** What a line reports: its moments, contacts, spans and keys, each fact at the entry it came from. */
const reportOf = (
  head: { readonly name: string; readonly type: string; readonly at: string },
  cast: Pick<Film.Cast<unknown>, "duration" | "moments" | "contacts" | "spans">,
  keys: ReadonlyArray<Script.Placed<unknown>>,
  source: Source
): FilmLine => ({
  ...head,
  duration: cast.duration,
  moments: Array.map(cast.moments, (m) => ({ ...m, fact: entryOf(source, m.fact) })),
  contacts: Array.map(cast.contacts, (c) => ({ ...c, index: entryOf(source, c.index) })),
  spans: Array.map(cast.spans, (s) => ({ ...s, fact: entryOf(source, s.fact) })),
  keys: Array.map(keys, (k) => ({ time: k.time, name: k.name, fact: entryOf(source, k.fact) }))
})

/** A size in px. */
interface Size {
  readonly width: number
  readonly height: number
}

/** The plate: a picture of the page under every frame, as a line that never moves. */
const plateOf = (plate: FilmPlate, view: Stage.Box, size: Size): Film.Cast<never> => {
  const picture: Scene.Image = {
    _tag: "Image",
    id: "picture",
    role: "decoration",
    href: plate.href,
    ...(plate.box ?? view)
  }
  const scene: Scene.Scene = { ...Scene.empty(size.width, size.height), marks: [picture] }
  return {
    name: "plate",
    duration: Duration.zero,
    moments: [],
    contacts: [],
    spans: [],
    ...(plate.fixed === true ? { fixed: true } : {}),
    scene: () => Effect.succeed(scene),
    point: () => Effect.succeedNone
  }
}

type Narration = FilmInput["narration"]

/** The page's scroll, planned: its `Scrolled` facts, the page as an actor. */
const planScroll = /*#__PURE__*/ Effect.fnUntraced(function*(scroll: FilmScroll, narration: Narration) {
  const { script, ...options } = scroll
  const read = readScript(Script.Fact, script, "/scroll/script/entries")
  const line = yield* Script.plan(read.script, View.scroller(options), View.top, { narration, seed: "scroll" })
  return { line, read }
})

/** The camera, planned: its shots against the lines it watches, riding the page's scroll. */
const planCamera = /*#__PURE__*/ Effect.fnUntraced(function*(
  camera: FilmCamera,
  casts: ReadonlyArray<Film.Cast<Text.TextMetrics>>,
  scroll: Option.Option<Script.Line<number>>
) {
  const { shots, watching: names, ...framing } = camera
  const read = readScript(View.Fact, shots, "/camera/shots/entries")
  const named = (name: string) => Array.findFirst(casts, (c) => c.name === name)
  const missing = Array.filterMap(names ?? [], (name, i) =>
    Option.match(named(name), {
      onNone: () =>
        Result.succeed(Problem.make("dangling-ref", `/camera/watching/${i}`, `no line of the cast is named ${name}`)),
      onSome: () => Result.failVoid
    }))
  const watching = names === undefined ? casts : Array.getSomes(Array.map(names, named))
  const line = yield* View.plan(read.script, { ...framing, watching, scroll: Option.getOrUndefined(scroll) })
  return { line, read, missing }
})

/** The cast's lines, planned on the stage at the rate: each its script from its first state. */
const planCast = (members: ReadonlyArray<Member>, narration: Narration) =>
  Effect.forEach(
    members,
    (m) => Effect.map(Script.plan(m.script, m.actor, m.first, { narration, seed: m.name }), (line) => ({ m, line })),
    { concurrency: 1 }
  )

/** Said when the cast is empty: a film draws its lines. */
const EMPTY = /*#__PURE__*/ Problem.make(
  "missing-field",
  "/cast",
  "the cast is empty: a film draws its lines, and has none"
)

const CAST = /^\/cast\/(\d+)/

/**
 * What the film's frames show (`Motion.audit`): text a viewer sees too small to read or outside the frame, each at the
 * line written that draws it (`places[i]` for the film's line `i`), its frames in its words.
 */
const audited = /*#__PURE__*/ Effect.fnUntraced(
  function*(film: Film.Film<Text.TextMetrics>, places: ReadonlyArray<string>) {
    const findings = yield* Motion.audit(film)
    const lineOf = (at: string): string => {
      const found = CAST.exec(at)
      return (found === null ? undefined : places[globalThis.Number(found[1])]) ?? at
    }
    return Array.map(findings, (f) => placed(lineOf)(f.problem))
  }
)

/**
 * A film written as data, planned on its stage at its rate: the film its lines make, each line as planned, and every
 * Problem in it, at its place in the film written. Never fails: what can't be planned is a Problem, and left out.
 * @stability unstable
 */
export const film: (input: FilmInput) => Effect.Effect<PlannedFilm, never, Text.TextMetrics> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Agent/film"
)(function*(input) {
  const served = Array.map(yield* Diagram.Types, Diagram.typeOf)
  const read = Array.map(input.cast, readMember(served, new Set<string>()))
  const members = Array.getSomes(Array.map(read, (r) => r.member))
  const size = yield* sizeOf(input, members)
  const stage = snapshotOf(input.stage, size)
  const rate = rateOf(input.rate)
  const reading = Stage.Stage.of({ now: Effect.succeed(stage), changes: Stream.make(stage) })
  const onStage = <A, R>(effect: Effect.Effect<A, never, R>) =>
    effect.pipe(Effect.provideService(Stage.Stage, reading), Effect.provideService(Script.FrameRate, rate))
  const planned = yield* onStage(planCast(members, input.narration))
  const casts = Array.map(planned, ({ line, m }) => castOf(line, m))
  const scroll = input.scroll === undefined
    ? Option.none()
    : Option.some(yield* onStage(planScroll(input.scroll, input.narration)))
  const scrollLine = Option.map(scroll, (s) => s.line)
  const camera = input.camera === undefined
    ? Option.none()
    : Option.some(yield* onStage(planCamera(input.camera, casts, scrollLine)))
  const plate = input.plate === undefined ? [] : [plateOf(input.plate, stage.view, size)]
  const film = Film.make({
    cast: [...plate, ...casts],
    ...size,
    scroll: Option.getOrUndefined(scrollLine),
    camera: Option.getOrUndefined(Option.map(camera, (c) => c.line)),
    rate
  })
  const castLines = Array.map(planned, ({ line, m }, i) => ({
    report: reportOf({ name: m.name, type: m.type, at: m.at }, casts[i] ?? line, line.keys, m.source),
    problems: Array.map(line.problems, placed(fromPlan(m.source, m.at)))
  }))
  const scrollLines = Option.match(scroll, {
    onNone: () => [],
    onSome: ({ line, read }) => [{
      report: reportOf({ name: "scroll", type: "scroll", at: "/scroll" }, line, line.keys, read.source),
      problems: [...read.problems, ...Array.map(line.problems, placed(fromPlan(read.source, "/scroll")))]
    }]
  })
  const cameraLines = Option.match(camera, {
    onNone: () => [],
    onSome: ({ line, missing, read }) => [{
      report: reportOf({ name: "camera", type: "camera", at: "/camera" }, line, line.keys, read.source),
      problems: [...missing, ...read.problems, ...Array.map(line.problems, placed(fromPlan(read.source, "/camera")))]
    }]
  })
  const lines = [...castLines, ...scrollLines, ...cameraLines]
  const places = [...Array.map(plate, () => "/plate"), ...Array.map(planned, ({ m }) => m.at)]
  return {
    film,
    lines: Array.map(lines, (l) => l.report),
    problems: [
      ...(input.cast.length === 0 ? [EMPTY] : []),
      ...Array.flatMap(read, (r) => r.problems),
      ...Array.flatMap(lines, (l) => l.problems),
      ...(yield* audited(film, places))
    ],
    stage
  }
})
