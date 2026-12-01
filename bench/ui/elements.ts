// Measure 7 of MAP.md's Performance section: the HTML and the elements a board puts on a page. Each of kace's
// diagrams and each of Mermaid's documented examples (Pele's corpus) is drawn on its board and rendered to a
// string, as a prerendered page ships it, before the board has measured its room. That string is held to 1.3
// times the larger of the board's two forms rendered alone, its drawing in a wide room and in a phone's narrowest,
// so a board that hasn't measured never ships its cards twice; and the totals over every example are held to
// budgets in elements.json, set from a measure, which move only by a decision.
//
//   bun run elements            each example's bytes, elements and ratio, as a table
//   bun run elements --check    the same, and exits 1 when an example or a total misses its budget, or a board shifts
//   bun run elements --update   writes the totals measured now into elements.json, for a decision to keep
//
// The script runs with the source condition, as package.json's `elements` gives it, since the tests' flows it
// draws import the package by its name.
//
// The same strings say what can be said of layout shift with no browser (the plan's budget: no shift for a
// diagram known at build). Before the board knows its room it draws what its type draws with none, and once it
// has measured it draws its type in that room. A diagram the build drew is a picture the page passes as its own
// type, so it's drawn the same in every room: each of kace's diagrams and Mermaid's flowcharts is drawn so, and in
// a wide room, a phone's and either side of 600, where a flowchart takes its rail, the plane the board then draws
// must be the one it shipped, the same box and the same marks in the same order. Rooms are whole pixels, as the
// board's mount rounds its room down. What it can't say is what a browser adds: how tall the cards are, and when the
// page's styles and fonts arrive. `bun run scores` on a page with a board reads those.
// A flow fitted on the page (`Flowchart.type`, no build) is counted and not held: it is fitted to the room the
// board measures, which the page shipped before knowing, so some are drawn another way once they measure.
//
// Bytes, elements and what a string states don't move with the machine, so each gates alone (rule 12).
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Html, HtmlServer } from "@effect/ui/html"
import { Console, Effect, FileSystem, Option, Path, Result, Runtime, Schema } from "effect"
import { Command, Flag } from "effect/cli"
import type { Mark } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Flowchart } from "effect-diagram/types"
import { explained, flowing, links } from "../../examples/labelsBank.ts"
import { feeds } from "../../examples/ptr.ts"
import { everyRecord } from "../../examples/where.ts"
import { counterfeit, lanes, ship } from "../../test/guide.ts"
import { renderMermaid } from "../mermaid.ts"
import { Board } from "../../src/ui/index.ts"
import * as Elements from "../../src/ui/internal/Elements.ts"

type Counted = Readonly<{ bytes: number; elements: number }>

/** `read` is how many rooms a board was read in for a shift, `shifts` what was found there, and `refits` the rooms where a flow fitted on the page changes. */
type Measured = Readonly<{ name: string; shipped: Counted; form: Counted; read: number; shifts: ReadonlyArray<string>; refits: ReadonlyArray<number> }>

/** The most a board not yet measured may ship, against one form alone. */
const RATIO = 1.3

const count = (html: string): Counted => ({ bytes: Buffer.byteLength(html), elements: (html.match(/<[a-zA-Z]/g) ?? []).length })

const MARKERS = /<!--(?:[[\]][^>]*?|)-->/g

/** A page that is only this view, rendered to a string as a prerendered page ships it. */
const toString = (view: (h: Html.H<never>) => ReturnType<typeof Elements.element<never>>): string => {
  const Page = Html.component({ name: "BoardPage", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => view(h)
  })
  return Effect.runSync(HtmlServer.renderToHtml(Page, {}, { budget: 0 })).html.replace(MARKERS, "")
}

/** A node's card as a page draws one: its words and its note, in two spans. A mark that draws no node of the diagram is drawn as a mark. */
const cardOf = (diagram: Flowchart.Model, h: Html.H<never>) => (mark: Mark.Mark) => {
  const [part, at] = mark.of
  const node = mark.role === "node" && part === "nodes" && typeof at === "number" ? diagram.nodes[at] : undefined
  return node === undefined
    ? undefined
    : h.div.class("tile").children(h.span.class("label").children(node.label), ...(node.note === undefined ? [] : [h.span.class("note").children(node.note)]))
}

/** A board a page draws, with its cards: its type, the state, and the diagram the cards are the nodes of, where it has one. */
type Shown<S> = Readonly<{ board: Board.Of<S>; diagram: Flowchart.Model | undefined }>

/** The board rendered to a string in a room, or before it has measured one. */
const boardAt = <S>(shown: Shown<S>, width: number | undefined): string =>
  toString((h) => {
    const model = { ...Board.init({ id: "board" }), width: Option.fromUndefinedOr(width) }
    const card = shown.diagram === undefined ? undefined : cardOf(shown.diagram, h)
    return Elements.element(Board.elements(model, shown.board, { card }), h)
  })

/** A picture as its own type, as a page passes a drawing the build made. */
const PICTURE: Board.Draws<Mark.Picture> = { draw: (picture) => picture }

/** What a reader may do on each board of a diagram: pin a part, as postalref's figures and the study notebook let them. */
const PINNED = [Board.pin]

/** The drawing the board draws in a room, alone: as a picture shipped before the board measures, so with no hidden copy of a card to measure. */
const formAt = (shown: Shown<Flowchart.Model>, width: number): Counted =>
  count(boardAt({ ...shown, board: { type: PICTURE, state: Board.drawn({ ...Board.init({ id: "board" }), width: Option.some(width) }, shown.board), allow: PINNED } }, undefined))

const said = (html: string, what: string, pattern: RegExp): RegExpExecArray => {
  const found = pattern.exec(html)
  if (found === null) throw new Error(`a board's HTML states no ${what}: ${html.slice(0, 200)}`)
  return found
}

const PLANE = /class="ed-plane[^"]*" style="position: relative; width: ([\d.]+)px; height: ([\d.]+)px/

/** What a board's string shows: its plane's box, and the marks on it in order. */
const planeOf = (html: string): string => {
  const [, width, height] = said(html, "box for its plane", PLANE)
  const marks = [...html.matchAll(/data-mark="([^"]*)"/g)].map((found) => found[1])
  return `its plane, ${width} by ${height} pixels, with ${marks.length} marks: ${marks.join(" ")}`
}

/** A desk's room, a tablet's and a phone's. */
const ROOMS = [1200, 700, 390] as const

const short = (shown: string): string => shown.replace(/, with .*$/, "")

/** Each room of these where the board, once it has measured, draws something other than it shipped. */
const shiftsOf = <S>(shown: Shown<S>, rooms: ReadonlyArray<number>): ReadonlyArray<Readonly<{ room: number; was: string; is: string }>> => {
  const was = planeOf(boardAt(shown, undefined))
  return rooms.flatMap((room) => {
    const is = planeOf(boardAt(shown, room))
    return was === is ? [] : [{ room, was: short(was), is: short(was) === short(is) ? `${short(is)}, not the same marks` : short(is) }]
  })
}

/** The widest room the narrowest form is drawn in, and a room wider than any drawing. */
const ROOM = { wide: 100_000, narrow: 1 }

/** The room under which the flowchart takes its rail, a phone's. */
const PHONE = 600

/** The rooms a board the build drew is read in for a shift: a desk's, a phone's, and either side of where the flowchart takes its rail. */
const BUILT_ROOMS = [ROOMS[0], ROOMS[2], PHONE, PHONE - 1]

/**
 * A diagram drawn on the board a page draws it on, as the flowchart's type lays it out in the page; and drawn as the
 * build draws it, a picture the page passes. Nothing for a diagram the flowchart's own check doesn't pass, whose
 * page shows its problems and no board.
 */
const ofBoard = (name: string, diagram: Flowchart.Model): Measured | undefined => {
  if (Result.isFailure(Flowchart.checked(diagram))) return undefined
  const flow: Shown<Flowchart.Model> = { board: { type: Flowchart.type, state: diagram, allow: PINNED }, diagram }
  const built: Shown<Mark.Picture> = { board: { type: PICTURE, state: Flowchart.type.draw(diagram), allow: PINNED }, diagram }
  const wide = formAt(flow, ROOM.wide)
  const narrow = formAt(flow, ROOM.narrow)
  return {
    name,
    shipped: count(boardAt(flow, undefined)),
    form: wide.bytes >= narrow.bytes ? wide : narrow,
    read: BUILT_ROOMS.length,
    shifts: shiftsOf(built, BUILT_ROOMS).map((shift) => `${name} shifts in a room of ${shift.room} pixels: ${shift.was} before the board measures, ${shift.is} after`),
    refits: shiftsOf(flow, ROOMS).map((shift) => shift.room)
  }
}

/** A type's picture on the still board, as a page shows a figure the build drew. */
const ofFigure = (name: string, text: string): Measured | undefined => {
  const drawn = renderMermaid(text)
  if (Result.isFailure(drawn)) return undefined
  const html = boardAt({ board: { type: PICTURE, state: drawn.success.picture }, diagram: undefined }, undefined)
  return { name, shipped: count(html), form: count(html), read: 0, shifts: [], refits: [] }
}

const KACE: ReadonlyArray<readonly [string, Flowchart.Model]> = [
  ["kace links", links],
  ["kace flowing", flowing],
  ["kace explained", explained],
  ["kace feeds", feeds],
  ["kace every record", everyRecord],
  ["kace ship", ship],
  ["kace counterfeit", counterfeit],
  ["kace lanes", lanes]
]

type Budgets = Readonly<{ note: string; ratio: number; bytes: number; elements: number }>

class ElementsMissed extends Schema.TaggedError<ElementsMissed>()("ElementsMissed", {}) {
  override readonly [Runtime.errorExitCode] = 1
  override readonly [Runtime.errorReported] = false
}

const command = Command.make(
  "elements",
  {
    check: Flag.Boolean("check").pipe(Flag.withDefault(false)),
    update: Flag.Boolean("update").pipe(Flag.withDefault(false))
  },
  Effect.fnUntraced(function*({ check, update }) {
    const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
    const budgetsPath = yield* path.fromFileUrl(new URL("./elements.json", import.meta.url))
    const corpusDir = yield* path.fromFileUrl(new URL("../../test/corpus/", import.meta.url))
    const readCorpus = (file: string) =>
      Effect.map(fs.readFileString(path.join(corpusDir, file)), (text): ReadonlyArray<string> => JSON.parse(text))
    const [flowCorpus, corpusFiles, budgetsText] = yield* Effect.all([
      readCorpus("flowchart-docs.json"),
      fs.readDirectory(corpusDir),
      fs.readFileString(budgetsPath)
    ], { concurrency: "unbounded" })
    const otherFiles = corpusFiles.filter((file) => file.endsWith("-docs.json") && file !== "flowchart-docs.json").sort()
    const otherCorpora = yield* Effect.forEach(
      otherFiles,
      (file) => Effect.map(readCorpus(file), (texts) => [file, texts] as const),
      { concurrency: "unbounded" }
    )
    const measured: ReadonlyArray<Measured> = [
      ...KACE.flatMap(([name, diagram]) => ofBoard(name, diagram) ?? []),
      // A flowchart is drawn by its type on the page's board, and every other type as the picture the build drew.
      ...flowCorpus.flatMap((text, index) => {
        const read = Mermaid.Flowchart.read(text)
        return Result.isSuccess(read) ? (ofBoard(`flowchart ${index}`, read.success.model) ?? []) : []
      }),
      ...otherCorpora.flatMap(([file, texts]) => texts.flatMap((text, index) => ofFigure(`${file.replace("-docs.json", "")} ${index}`, text) ?? []))
    ]
    const total = (pick: (item: Measured) => Counted): Counted =>
      measured.reduce((sum, item) => ({ bytes: sum.bytes + pick(item).bytes, elements: sum.elements + pick(item).elements }), { bytes: 0, elements: 0 })
    const shipped = total((item) => item.shipped)
    const form = total((item) => item.form)
    const ratioOf = (item: Measured): number => Math.max(item.shipped.bytes / item.form.bytes, item.shipped.elements / item.form.elements)
    const budgets: Budgets = JSON.parse(budgetsText)
    const over = measured.filter((item) => ratioOf(item) > RATIO + 0.005)
    const worst = [...measured].sort((a, b) => ratioOf(b) - ratioOf(a)).slice(0, 12)
    const pad = (value: string | number, width: number): string => String(value).padEnd(width)
    yield* Console.log(`${pad("example", 22)}${pad("shipped", 22)}${pad("one form", 22)}ratio`)
    for (const item of worst) {
      yield* Console.log(`${pad(item.name, 22)}${pad(`${item.shipped.bytes} B, ${item.shipped.elements} el`, 22)}${pad(`${item.form.bytes} B, ${item.form.elements} el`, 22)}${ratioOf(item).toFixed(2)}`)
    }
    yield* Console.log(`… the ${measured.length - worst.length} others are nearer one form.`)
    yield* Console.log(`${measured.length} examples: ${shipped.bytes} bytes and ${shipped.elements} elements shipped, against ${form.bytes} and ${form.elements} in one form each.`)
    if (update) {
      yield* fs.writeFileString(budgetsPath, `${JSON.stringify({ ...budgets, bytes: shipped.bytes, elements: shipped.elements }, null, 2)}\n`)
      yield* Console.log(`elements.json now holds ${shipped.bytes} bytes and ${shipped.elements} elements.`)
    }
    const flows = measured.filter((item) => item.read > 0)
    const shifts = measured.flatMap((item) => item.shifts)
    const read = measured.reduce((sum, item) => sum + item.read, 0)
    yield* Console.log(`${shifts.length} shifts in ${read} readings: each of ${flows.length} boards drawn as its build drew it, in a room of ${ROOMS[0]} pixels, one of ${ROOMS[2]}, and the two either side of ${PHONE}.`)
    yield* Console.log(`A flow fitted on the page is watched and not held: of ${flows.length}, ${ROOMS.map((room) => `${flows.filter((item) => item.refits.includes(room)).length} in a room of ${room} pixels`).join(", ")} are drawn another way once they measure.`)
    const missed = [
      ...shifts,
      ...(read === 0 ? ["no board was read for a shift"] : []),
      ...over.map((item) => `${item.name} ships ${ratioOf(item).toFixed(2)} times one form, over ${RATIO}`),
      ...(shipped.bytes > budgets.bytes ? [`the examples ship ${shipped.bytes} bytes, over ${budgets.bytes}`] : []),
      ...(shipped.elements > budgets.elements ? [`the examples ship ${shipped.elements} elements, over ${budgets.elements}`] : [])
    ]
    for (const line of missed) yield* Console.log(`missed: ${line}`)
    if (check && missed.length > 0) return yield* ElementsMissed.make()
  })
)

Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
