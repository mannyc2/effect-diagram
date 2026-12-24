/**
 * A film written as data, planned (DESIGN-3 §5, §16): each line of its cast an actor of a type served
 * (`Actor.make`), its script read against the facts that type understands and planned on the page the film names,
 * at its rate; then the page's scroll, and the camera, which watches the cast and rides the scroll. Every mistake is
 * a Problem at its place in the film, never a failure: a line whose type isn't served is left out, a first state is
 * salvaged, and an entry that doesn't read is left out of its script. The film the lines make is what `film_sheet`
 * draws stills of and the CLI's `film` command records; its frames are audited as a timeline's are (`Motion.audit`),
 * and what they show (text too small to read, or cut by the frame) is among its Problems, at the line that draws it.
 */
import * as Actor from "@effect-diagram/core/Actor"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Film from "@effect-diagram/motion/Film"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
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
  FilmEntry,
  FilmInput,
  FilmMember,
  FilmPage,
  FilmPlate,
  FilmRate,
  FilmScript,
  PlannedLine
} from "./filmTypes.ts"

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
  /** The page the lines were planned on: the film's, or an empty page the frame's size. */
  readonly page: Page.Snapshot
}

/** The rate a film is planned at when it names none: the library's. */
const SIXTY = /*#__PURE__*/ Rational.makeUnsafe(60n, 1n)

/** A film's rate, exact: a number as the nearest ratio, a ratio as it is. */
export const rateOf = (rate: FilmRate = SIXTY): Rational.Rational =>
  typeof rate === "number" ? Option.getOrElse(Rational.fromNumber(rate), () => SIXTY) : rate

/** Problems moved to their place in the film: `to` maps each one's pointer, and each related one. */
const placed = (problems: ReadonlyArray<Problem.Problem>, to: (at: string) => string): Array<Problem.Problem> =>
  Array.map(problems, (p) => ({
    ...p,
    at: to(p.at),
    ...(p.related === undefined ? {} : { related: Array.map(p.related, to) })
  }))

/** A pointer whose first token is an index, given what that index names; undefined when it names nothing. */
const reindexed = (at: string, start: RegExp, name: (index: number) => string | undefined): string | undefined => {
  const found = start.exec(at)
  const named = found === null ? undefined : name(globalThis.Number(found[1]))
  return found === null || named === undefined ? undefined : `${named}${String.slice(at, found[0].length)}`
}

/** A script as read: the entries that read, and each one's place in the film, by its fact's index in the script. */
interface Read<F> {
  readonly script: Script.Script<F>
  readonly at: string
  readonly entries: ReadonlyArray<number>
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** An entry as `Script.decode` reads it: only the keys it has. */
const entryJson = (entry: FilmEntry) => ({
  ...(entry.at === undefined ? {} : { at: entry.at }),
  ...(entry.word === undefined ? {} : { word: entry.word }),
  fact: entry.fact
})

/** The script at `at`, its entries read against an actor's facts one at a time: one that doesn't read is left out. */
const readScript = <F>(facts: Schema.Codec<F, unknown>, script: FilmScript | undefined, at: string): Read<F> => {
  const decode = Script.decode(facts)
  const [read, failed] = Array.partition(
    script?.entries ?? [],
    (entry, i) =>
      Result.mapBoth(decode({ entries: [entryJson(entry)] }), {
        onFailure: (problems) => placed(problems, (p) => `${at}/${i}${String.replace(p, /^\/entries\/0/, "")}`),
        onSuccess: (one) => Array.map(one.entries, (entry) => ({ entry, i }))
      })
  )
  const kept = Array.flatten(read)
  return {
    script: Script.make(Array.map(kept, (k) => k.entry)),
    at,
    entries: Array.map(kept, (k) => k.i),
    problems: Array.flatten(failed)
  }
}

/** A line of the cast, read: its actor, its first state and its script. */
interface Member extends Pick<FilmLine, "at" | "name" | "type"> {
  readonly actor: Script.Actor<unknown, Script.Fact, Text.TextMetrics>
  readonly first: unknown
  readonly read: Read<Script.Fact>
  readonly offset: Page.Point | undefined
  readonly fixed: boolean
}

/** A name not yet taken: the one asked for, else the first of `name-2`, `name-3`… free. */
const freeName = (taken: Set<string>, name: string): string => {
  let candidate = name
  for (let n = 2; taken.has(candidate); n++) candidate = `${name}-${n}`
  taken.add(candidate)
  return candidate
}

/** A line of the cast read against the types served: none when its type isn't one, and the Problems in it. */
const readMember = (served: ReadonlyArray<Diagram.Any>, taken: Set<string>) =>
(
  member: FilmMember,
  k: number
): { readonly members: ReadonlyArray<Member>; readonly problems: ReadonlyArray<Problem.Problem> } => {
  const at = `/cast/${k}`
  const found = Diagram.byName(served, member.type)
  if (Option.isNone(found)) {
    const names = Array.join(Array.map(served, (d) => d.name), ", ")
    const message = `no type here is named ${member.type}; served: ${names}`
    return { members: [], problems: [Problem.make("unsupported", `${at}/type`, message, { severity: "error" })] }
  }
  const d = found.value
  const actor: Member["actor"] = Actor.make(d, member.width === undefined ? undefined : { width: member.width })
  const first = member.first === undefined
    ? { model: d.guide.example, problems: [] }
    : Diagram.salvage(d, member.first)
  const wanted = member.name ?? d.name
  const name = freeName(taken, wanted)
  const renamed = Problem.make("duplicate-id", `${at}/name`, `another line is named ${wanted}: this one is ${name}`)
  const read = readScript(actor.facts, member.script, `${at}/script/entries`)
  const fixed = member.fixed === true
  return {
    members: [{ at, name, type: d.name, actor, first: first.model, read, offset: member.at, fixed }],
    problems: [
      ...placed(first.problems, (p) => `${at}/first${p}`),
      ...(name === wanted || member.name === undefined ? [] : [renamed]),
      ...read.problems
    ]
  }
}

/** The frame's size: the film's, else the page's view's, else the largest first drawing's. */
const sizeOf = /*#__PURE__*/ Effect.fnUntraced(function*(input: FilmInput, members: ReadonlyArray<Member>) {
  if (input.width !== undefined && input.height !== undefined) return { width: input.width, height: input.height }
  if (input.page !== undefined) {
    return { width: input.width ?? input.page.view.width, height: input.height ?? input.page.view.height }
  }
  const drawn = yield* Effect.forEach(members, (m) =>
    Effect.map(m.actor.draw(m.first), (scene) => ({
      width: (m.offset?.x ?? 0) + scene.width,
      height: (m.offset?.y ?? 0) + scene.height
    })), { concurrency: 1 })
  const most = (pick: (s: Size) => number) => Math.max(1, Number.ReducerMax.combineAll(Array.map(drawn, pick)))
  return { width: input.width ?? most((s) => s.width), height: input.height ?? most((s) => s.height) }
})

/** The page a film names, as a snapshot; an empty page the frame's size when it names none. */
const snapshotOf = (page: FilmPage | undefined, size: Size): Page.Snapshot => {
  const { parts, view } = page ?? { parts: {}, view: { x: 0, y: 0, ...size } }
  const snapshot = isPairs(parts)
    ? { parts: HashMap.fromIterable(parts), surfaces: [], view }
    : Page.snapshotOf(parts, view)
  return { ...snapshot, surfaces: page?.surfaces ?? Page.tops(snapshot.parts) }
}

/** Whether a page's parts are a `Page.Snapshot`'s `[id, shape]` pairs rather than a record. */
const isPairs = (parts: FilmPage["parts"]): parts is Extract<FilmPage["parts"], ReadonlyArray<unknown>> =>
  Array.isArray(parts)

/** A point moved by an offset. */
const moved = (p: Page.Point, by: Page.Point): Page.Point => ({ x: p.x + by.x, y: p.y + by.y })

/** A line as one of the film's cast, under its name, its drawing and points moved to where it is on the page. */
const castOf = <S>(line: Script.Line<S, Text.TextMetrics>, m: Member): Film.Cast<Text.TextMetrics> => {
  const cast = Film.cast(line, m.name, { fixed: m.fixed })
  const by = m.offset
  if (by === undefined || (by.x === 0 && by.y === 0)) return cast
  const point = <A extends { readonly point?: Page.Point | undefined }>(a: A): A =>
    a.point === undefined ? a : { ...a, point: moved(a.point, by) }
  return {
    ...cast,
    moments: Array.map(cast.moments, point),
    contacts: Array.map(cast.contacts, point),
    scene: (t) => Effect.map(cast.scene(t), (scene) => Scene.translate(scene, by)),
    point: (t, name) => Effect.map(cast.point(t, name), Option.map((p) => moved(p, by)))
  }
}

/** A size in px. */
interface Size {
  readonly width: number
  readonly height: number
}

/** The plate: a picture of the page under every frame, as a line that never moves. */
const plateOf = (plate: FilmPlate, view: Page.Box, size: Size): Film.Cast<never> => {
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
    fixed: plate.fixed === true,
    scene: () => Effect.succeed(scene),
    point: () => Effect.succeedNone
  }
}

/** A line as planned and what it says: each fact, and each Problem of the plan, at the entry it came from. */
const planned = <S, R>(
  { at, name, type }: Pick<FilmLine, "at" | "name" | "type">,
  read: Read<unknown>,
  line: Script.Line<S, R>,
  cast: Pick<Film.Cast<R>, "duration" | "moments" | "contacts" | "spans"> = line
): { readonly line: FilmLine; readonly problems: ReadonlyArray<Problem.Problem> } => {
  const entry = (fact: number): number => read.entries[fact] ?? fact
  const named = (i: number) => (read.entries[i] === undefined ? undefined : `${read.at}/${read.entries[i]}`)
  return {
    line: {
      name,
      type,
      at,
      duration: cast.duration,
      moments: Array.map(cast.moments, (m) => ({ ...m, fact: entry(m.fact) })),
      contacts: Array.map(cast.contacts, (c) => ({ ...c, index: entry(c.index) })),
      spans: Array.map(cast.spans, (s) => ({ ...s, fact: entry(s.fact) })),
      keys: Array.map(line.keys, (k) => ({ time: k.time, name: k.name, fact: entry(k.fact) }))
    },
    // A planner's pointer starts at a fact (`/2`, the line's third).
    problems: placed(line.problems, (p) => reindexed(p, /^\/(\d+)/, named) ?? `${at}${p}`)
  }
}

/**
 * A film written as data, planned on its page at its rate: the film its lines make, each line as planned, and every
 * Problem in it, at its place in the film written. Never fails: what can't be planned is a Problem, and left out.
 * @stability unstable
 */
export const film: (input: FilmInput) => Effect.Effect<PlannedFilm, never, Text.TextMetrics> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Agent/film"
)(function*(input) {
  const served = Array.map(yield* Diagram.Types, Diagram.typeOf)
  const read = Array.map(input.cast, readMember(served, new Set<string>()))
  const members = Array.flatMap(read, (r) => r.members)
  const size = yield* sizeOf(input, members)
  const page = snapshotOf(input.page, size)
  const rate = rateOf(input.rate)
  const { narration } = input
  const { camera, casts, lines, scroll } = yield* Effect.gen(function*() {
    const lines: Array<ReturnType<typeof planned>> = []
    const casts: Array<Film.Cast<Text.TextMetrics>> = []
    for (const m of members) {
      const line = yield* Script.plan(m.read.script, m.actor, m.first, { narration, seed: m.name })
      const cast = castOf(line, m)
      casts.push(cast)
      lines.push(planned(m, m.read, line, cast))
    }
    let scroll: Script.Line<number> | undefined
    if (input.scroll !== undefined) {
      const { script, ...options } = input.scroll
      const read = readScript(Script.Fact, script, "/scroll/script/entries")
      scroll = yield* Script.plan(read.script, View.scroller(options), View.top, { narration, seed: "scroll" })
      const { line, problems } = planned({ name: "scroll", type: "scroll", at: "/scroll" }, read, scroll)
      lines.push({ line, problems: [...read.problems, ...problems] })
    }
    if (input.camera === undefined) return { camera: undefined, casts, lines, scroll }
    // The camera's shots are planned against the lines it watches, riding the page's scroll.
    const { shots, watching: names, ...framing } = input.camera
    const read = readScript(View.Fact, shots, "/camera/shots/entries")
    const missing = Array.flatMap(names ?? [], (name, i) =>
      Array.some(casts, (c) => c.name === name)
        ? []
        : [Problem.make("dangling-ref", `/camera/watching/${i}`, `no line of the cast is named ${name}`)])
    const watching = names === undefined ? casts : Array.flatMap(names, (n) => Array.filter(casts, (c) => c.name === n))
    const camera = yield* View.plan(read.script, { ...framing, watching, scroll })
    const { line, problems } = planned({ name: "camera", type: "camera", at: "/camera" }, read, camera)
    lines.push({ line, problems: [...missing, ...read.problems, ...problems] })
    return { camera, casts, lines, scroll }
  }).pipe(
    Effect.provideService(Page.Page, Page.Page.of({ now: Effect.succeed(page), changes: Stream.make(page) })),
    Effect.provideService(Script.FrameRate, rate)
  )
  const plate = input.plate === undefined ? [] : [plateOf(input.plate, page.view, size)]
  const film = Film.make({ cast: [...plate, ...casts], ...size, scroll, camera, rate })
  // What the frames show (text too small to read, or outside the frame), at the line written that draws it.
  const places = [...Array.map(plate, () => "/plate"), ...Array.map(members, (m) => m.at)]
  const shown = Array.map(yield* Motion.audit(film), (f) => f.problem)
  return {
    film,
    lines: Array.map(lines, (l) => l.line),
    problems: [
      ...(input.cast.length > 0
        ? []
        : [Problem.make("missing-field", "/cast", "the cast is empty: a film draws its lines, and has none")]),
      ...Array.flatMap(read, (r) => r.problems),
      ...Array.flatMap(lines, (l) => l.problems),
      ...placed(shown, (at) => reindexed(at, /^\/cast\/(\d+).*/s, (i) => places[i]) ?? at)
    ],
    page
  }
})
