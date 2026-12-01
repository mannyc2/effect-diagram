/**
 * Renders boards as a page ships them, styles them with a board.css, and has headless Chrome report every element's
 * computed style and how many elements each of the stylesheet's selectors matches. Run it before and after a change
 * to the stylesheet or to what a board draws, then scripts/probe-css-diff.ts on the two reports: it lists every
 * style the change moved, on every board. Step 11 cut board.css by it.
 *
 * The boards, each in its own section of one page:
 * - every documented example of every type: the first two each corpus reads, pinned on the first part a press
 *   reaches and hovered on the last, and the first one still; a flowchart's and a swimlane's in a phone's width too;
 * - the guide's flows and kace's own, 900 and 390 pixels wide, pinned and hovered;
 * - a step read with a pin, a rail's ways, jumps and far stops, a swimlane with bands, steps and a route, kace's
 *   permit stepped and pinned, a kind pinned by its legend, a card in a diamond pinned, a line of no kind under the
 *   mouse, and a part of a kind under it, a C4 person's card in its outline and a mind map's branch drawn as marks;
 * - a kanban card held by a drag; a kanban card of a priority and a mind map's branch, each under the mouse far from
 *   a pin; and the casebook's figure, a `Plane` in a page's `div.ed-board` that hears a press and a mouse: pinned with
 *   another part under the mouse, pinned alone, and with the mouse alone over a line.
 *
 *   bun --conditions=@effect-diagram/source scripts/probe-css.ts before.json                    the package's board.css, before the change
 *   bun --conditions=@effect-diagram/source scripts/probe-css.ts after.json                     and after it
 *   bun --conditions=@effect-diagram/source scripts/probe-css.ts other.json path/to/board.css   another stylesheet
 *   bun scripts/probe-css-diff.ts before.json after.json
 *
 * Each report keeps the page Chrome read beside it, as before.html, and the probe prints the selectors no board
 * matches. Each selector of a rule's list is counted alone, the list split at each comma outside parentheses and
 * quotes, so `[stroke^="var(--ed-series-1,"]` is one. A selector is counted without its :hover, :focus and :active and
 * its ::before and ::after, so a rule a reader's mouse or keys reach counts every element it could style. It runs
 * Google Chrome from its macOS path, as chrome-widths.ts does.
 *
 * The page holds its boards in a `<template>`, and the script Chrome runs puts them all in at once before it reads a
 * style, as a page's view puts a board in whole. So Chrome lays each board out once, whole, however its parser
 * happens to pause. Chrome may lay a page out while it is still reading it, and a board it laid out partway through
 * its drawing has its plane read `margin-left: 0px` where the plane sits centred: Chrome's `getComputedStyle` loses
 * the auto margins' used value when a layout reaches the plane only through its absolutely placed ground and
 * drawing, as the rest of the drawing going in does. Where the parser pauses is up to its timing, so a run now and
 * then said it of `xychart-1`. Waiting doesn't mend it: read after a ResizeObserver's call, as a board measures its
 * room, or a second after the page's load, the plane says 0px still.
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Html, HtmlServer } from "@effect/ui/html"
import { Config, Console, Effect, FileSystem, Option, Path, Result, Schema, Stream } from "effect"
import { Argument, Command } from "effect/cli"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { Drag } from "effect-diagram/drag"
import { Mermaid } from "effect-diagram/mermaid"
import { Mark } from "effect-diagram"
import { Flowchart, Kanban, Swimlane } from "effect-diagram/types"
import * as Diagram from "../../src/model/Diagram.ts"
import { Board, Plane } from "../../src/ui/index.ts"
import * as Elements from "../../src/ui/internal/Elements.ts"
import { explained, flowing, links } from "../../examples/labelsBank.ts"
import { feeds } from "../../examples/ptr.ts"
import { everyRecord } from "../../examples/where.ts"
import { counterfeit, lanes, ship } from "../../test/guide.ts"
import { permitAtBmeu } from "../../test/repeats.ts"
import { renderMermaid as readText } from "../../bench/mermaid.ts"

const DEFAULT_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const defaultStylesheet = Effect.map(Path.Path, (path) => path.join(import.meta.dirname, "../../src/internal/browser/board.css"))
const corpusDir = Effect.map(Path.Path, (path) => path.join(import.meta.dirname, "../../test/corpus"))

const SOLD = Diagram.make({
  title: "Sold",
  nodes: { buyer: { label: "Buyer" }, site: { label: "Label site" }, label: { label: "Counterfeit label" }, carrier: { label: "Carrier" } },
  edges: [{ from: "buyer", to: "site", label: "pays" }, { from: "site", to: "label", label: "prints" }, { from: "label", to: "carrier" }],
  steps: [{ nodes: ["buyer", "site"], note: "Pays." }, { nodes: ["site", "label"], note: "Prints." }, { nodes: ["label", "carrier"], note: "Ships." }]
})
const FORK = Diagram.make({
  title: "Fork",
  nodes: { a: { label: "Order" }, b: { label: "Paid?", shape: "diamond" }, c: { label: "Pack the box" }, d: { label: "Send a reminder" }, e: { label: "Ship it" } },
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c", label: "yes" }, { from: "b", to: "d", label: "no" }, { from: "d", to: "a" }, { from: "c", to: "e" }]
})
const SHAPES = Diagram.make({
  title: "Shapes",
  nodes: { a: { label: "Start", shape: "sm-circ" }, b: { label: "Check", shape: "diamond" }, c: { label: "Store", note: "Holds the orders", shape: "cyl" }, d: { label: "Done" } },
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "b", to: "d" }]
})
const BANDED = Schema.decodeUnknownSync(Swimlane.Model)({
  title: "Mail",
  lanes: [{ id: "one", label: "Sender" }, { id: "two", label: "Carrier" }],
  bands: [{ id: "paper", label: "Paper" }, { id: "parcel", label: "Parcel" }],
  nodes: [{ id: "a", label: "Posts", lane: "one", band: "paper" }, { id: "b", label: "Sorts", lane: "two", band: "paper" }, { id: "c", label: "Weighs", lane: "two", band: "parcel" }],
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }],
  steps: [{ nodes: ["a"], note: "It is posted." }, { nodes: ["b"], note: "It is sorted." }, { nodes: ["c"], note: "It is weighed." }],
  route: true
})
const WORK = Kanban.make({ title: "Work", columns: [{ label: "Todo", cards: [{ label: "Write" }, { label: "Test" }] }, { label: "Done", cards: [{ label: "Ship" }] }] })
/** A kanban whose cards of High and Low priority draw their priority's bar at 0.55 of itself. */
const URGENT = Kanban.make({
  title: "Urgent",
  columns: [{ label: "Todo", cards: [{ label: "Write", priority: "High" }, { label: "Test", priority: "Medium" }] }, { label: "Done", cards: [{ label: "Ship", priority: "Low" }] }]
})

/** One board on the page: its section's name and width, and the HTML the board's view renders. */
type Case = Readonly<{ name: string; width: number; html: string }>

/** What a reader does to a board once it's measured, given what it draws then. */
type Script = (picture: Mark.Picture) => ReadonlyArray<Board.Event>

const MARKERS = /<!--(?:[[\]][^>]*?|)-->/g

const render = <Message = never>(body: (h: Html.H<Message>) => ReturnType<typeof Elements.element<Message>>): string => {
  const Page = Html.component({ name: "Probe", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => body(h as unknown as Html.H<Message>) as never
  })
  return Effect.runSync(HtmlServer.renderToHtml(Page, {}, { budget: 0 })).html.replace(MARKERS, "")
}

/** A page's card: its mark's words and a link, so a part a reader presses in a card is there to style. */
const card = (h: Html.H<never>) => (mark: Mark.Mark) =>
  h.div.class("page-card").children(h.span(mark.words?.lines[0]?.runs[0]?.text ?? mark.id), h.a.attr("href", "#").class("page-link").children("more"))

const board = <S>(name: string, of: Board.Of<S>, width: number, script: Script): Case => {
  let model = Board.update(Board.init({ id: name }), { _tag: "Measured", width, sizes: {} }, of)[0]
  for (const event of script(Board.drawn(model, of))) model = Board.update(model, event, of)[0]
  return { name, width, html: render((h) => Elements.element(Board.elements(model, of, { card: card(h) }), h)) }
}

/** The parts a press reaches, or every part where none is. */
const pressables = (picture: Mark.Picture): ReadonlyArray<string> => {
  const pressed = picture.marks.filter((mark) => mark.press === true).map((mark) => mark.id)
  return pressed.length > 0 ? pressed : picture.marks.map((mark) => mark.id)
}

/** A pin on the first part a press reaches, then the mouse over the last. */
const pinAndHover: Script = (picture) => {
  const ids = pressables(picture)
  return ids.length === 0 ? [] : [{ _tag: "Pressed", id: ids[0]! }, { _tag: "Hovered", id: Option.some(ids[ids.length - 1]!) }]
}
const pinOn = (id: string): Script => () => [{ _tag: "Pressed", id }]
/** A pin on the first mark with the role, and the mouse over the last, or only the pin. */
const pinRole = (role: string, hover: boolean): Script => (picture) => {
  const ids = picture.marks.filter((mark) => mark.role === role).map((mark) => mark.id)
  if (ids.length === 0) return []
  const pin: Board.Event = { _tag: "Pressed", id: ids[0]! }
  return hover ? [pin, { _tag: "Hovered", id: Option.some(ids[ids.length - 1]!) }] : [pin]
}
/** The mouse over the first mark with the role, with nothing pinned. */
const hoverRole = (role: string): Script => (picture) => {
  const id = picture.marks.find((mark) => mark.role === role && mark.press === true)?.id
  return id === undefined ? [] : [{ _tag: "Hovered", id: Option.some(id) }]
}
/** The mouse over a mark, with nothing pinned. */
const hoverOn = (id: string): Script => () => [{ _tag: "Hovered", id: Option.some(id) }]
const nothing: Script = () => []

/** A documented example of a type as a board a reader pins, by its corpus file's name and its place there. */
const documented = Effect.fnUntraced(function*(kind: string, at: number) {
  const [fs, path, dir] = yield* Effect.all([FileSystem.FileSystem, Path.Path, corpusDir])
  const texts: ReadonlyArray<string> = JSON.parse(yield* fs.readFileString(path.join(dir, `${kind}-docs.json`)))
  const { type, model } = Result.getOrThrow(readText(texts[at] ?? ""))
  return { type, state: model, allow: [Board.pin] } satisfies Board.Of<unknown>
})

const flow = (text: string): Diagram.Diagram => Result.getOrThrow(Mermaid.Flowchart.decode(text))

const cases = Effect.fnUntraced(function*() {
  const [fs, path, dir] = yield* Effect.all([FileSystem.FileSystem, Path.Path, corpusDir])
  const all: Array<Case> = []
  // Every documented example of every type: the first two each corpus reads, pinned and hovered, and the first still.
  const files = (yield* fs.readDirectory(dir)).filter((name) => name.endsWith("-docs.json")).sort()
  for (const file of files) {
    const kind = file.slice(0, -"-docs.json".length)
    const texts: ReadonlyArray<string> = JSON.parse(yield* fs.readFileString(path.join(dir, file)))
    let taken = 0
    for (const text of texts) {
      if (taken >= 2) break
      const read = readText(text)
      if (Result.isFailure(read)) continue
      const { type, model } = read.success
      try {
        all.push(board(`${kind}-${taken}`, { type, state: model, allow: [Board.pin, Board.steps] }, 900, pinAndHover))
        if (taken === 0) all.push(board(`${kind}-still`, { type, state: model, allow: [] }, 900, nothing))
        if (kind === "flowchart" || kind === "swimlane") all.push(board(`${kind}-${taken}-narrow`, { type, state: model, allow: [Board.pin] }, 390, pinAndHover))
      } catch (error) {
        yield* Console.error(`skipped ${kind} ${taken}: ${String(error).slice(0, 120)}`)
      }
      taken++
    }
  }

  // The guide's flows and kace's own, wide and narrow, pinned on the first part and hovered on the last.
  const named: ReadonlyArray<readonly [string, Diagram.Diagram]> = [
    ["sold", SOLD], ["fork", FORK], ["shapes", SHAPES], ["lanes", lanes], ["ship", ship], ["counterfeit", counterfeit],
    ["links", links], ["flowing", flowing], ["explained", explained], ["feeds", feeds], ["every-record", everyRecord]
  ]
  for (const [name, diagram] of named) {
    for (const width of [900, 390]) all.push(board(`${name}-${width}`, { type: Flowchart.type, state: diagram, allow: [Board.pin, Board.steps] }, width, pinAndHover))
  }

  // A step read with a pin on a part the step leaves out, and the rail's step, pin and ways.
  const flowchart = (diagram: Diagram.Diagram): Board.Of<Diagram.Diagram> => ({ type: Flowchart.type, state: diagram, allow: [Board.pin, Board.steps] })
  all.push(board("sold-step-pin", flowchart(SOLD), 900, () => [{ _tag: "PickedStep", step: Option.some(2) }, { _tag: "Pressed", id: "node:carrier" }]))
  all.push(board("sold-step-narrow", flowchart(SOLD), 390, () => [{ _tag: "PickedStep", step: Option.some(1) }]))
  all.push(board("fork-pinned-narrow", flowchart(FORK), 390, pinOn("node:c")))
  all.push(board("ship-way-narrow", flowchart(ship), 390, (picture) => {
    const ways = picture.marks.filter((mark) => mark.role === "way")
    return ways.length === 0 ? [] : [{ _tag: "Pressed", id: ways[ways.length - 1]!.id }]
  }))

  // A kind pinned by its legend's entry, and the mouse over another.
  all.push(board("explained-legend", flowchart(explained), 900, pinRole("legend", true)))

  // A page's card in a diamond, pinned, which board.css outlines in the words' colour; and the mouse over a line of
  // no kind, whose heads board.css draws stronger.
  all.push(board("shapes-pinned", flowchart(SHAPES), 900, pinOn("node:b")))
  all.push(board("sold-line-hovered", flowchart(SOLD), 900, hoverRole("line")))
  // The mouse over a part of a kind, whose outline is in its kind's series tone, which board.css draws toward the
  // words' colour: a C4 person's card, in its outline, and a mind map's branch, drawn as marks.
  const [c4, mindmap] = yield* Effect.zip(documented("c4", 0), documented("mindmap", 0), { concurrent: true })
  all.push(board("c4-person-hovered", c4, 900, hoverOn("node:customerB")))
  all.push(board("mindmap-branch-hovered", mindmap, 900, hoverOn("node:Research")))

  // A swimlane with bands, steps and a route; kace's permit with its route; rails with a jump and a loop back.
  const swimlane: Board.Of<Swimlane.Model> = { type: Swimlane.type, state: BANDED, allow: [Board.pin, Board.steps] }
  all.push(board("swimlane-banded-step", swimlane, 900, () => [{ _tag: "PickedStep", step: Option.some(1) }]))
  all.push(board("swimlane-banded-pin", swimlane, 900, pinOn("node:b")))
  all.push(board("permit-step", flowchart(permitAtBmeu), 900, () => [{ _tag: "PickedStep", step: Option.some(3) }]))
  all.push(board("permit-pin", flowchart(permitAtBmeu), 900, pinAndHover))
  const rails: ReadonlyArray<readonly [string, Diagram.Diagram, number]> = [
    ["counterfeit-rail", counterfeit, 250],
    ["looped-rail", flow("flowchart LR\n  a --> b --> c\n  b -->|again| a"), 200],
    ["joined-rail", flow("flowchart LR\n  a -->|first| b --> c\n  d -.->|late| c"), 200]
  ]
  for (const [name, diagram, width] of rails) {
    const of: Board.Of<Diagram.Diagram> = { type: Flowchart.type, state: diagram, allow: [Board.pin] }
    all.push(board(name, of, width, nothing))
    all.push(board(`${name}-jump`, of, width, pinRole("jump", true)))
    all.push(board(`${name}-far`, of, width, (picture) => {
      const stops = picture.marks.filter((mark) => mark.role === "stop")
      return stops.length < 2 ? [] : [{ _tag: "Pressed", id: stops[0]!.id }, { _tag: "Hovered", id: Option.some(stops[stops.length - 1]!.id) }]
    }))
  }

  // A held part: a kanban's card taken by a drag, and moved.
  all.push(board("kanban-held", { type: Kanban.type, state: WORK, allow: [Board.pin, Drag.of(Kanban)] }, 600, (picture) => {
    const held = picture.marks.find((mark) => mark.id === "card:Test")
    if (held === undefined) return []
    const at = Mark.middle(held)
    return [{ _tag: "Grabbed", id: held.id, at }, { _tag: "Moved", at: { x: at.x + 40, y: at.y + 10 } }]
  }))

  // A part far from the pin under the mouse, which shows through the pin's fade at its own opacity: a kanban's card,
  // whose priority's bar, at 0.55 of itself, is a part of its own, and a mind map's branch, whose tint is its own.
  all.push(board("kanban-far-hovered", { type: Kanban.type, state: URGENT, allow: [Board.pin] }, 600, () => [{ _tag: "Pressed", id: "card:Write" }, { _tag: "Hovered", id: Option.some("card:Ship") }]))
  all.push(board("mindmap-far-hovered", mindmap, 900, () => [{ _tag: "Pressed", id: "node:Origins" }, { _tag: "Hovered", id: Option.some("node:Research") }]))

  // The casebook's figure, as apps/web/src/cases/parts.ts draws it: a Plane in the page's own `div.ed-board`. The page
  // keeps the pin and the part under the mouse, so each press and each mouse sends what the page keeps next, a press on
  // the pinned part letting it go, and the parts a press reaches are controls. It leaves out the page's `data-keep`,
  // which board.css never reads. A part pinned and another under the mouse, the pin alone, and the mouse alone over the
  // first line, which sold-line-hovered hovers on the board.
  const picture = Flowchart.type.draw(SOLD, { room: 900 })
  const plane = (name: string, pressed: string | undefined, hover: string | undefined): Case => ({
    name,
    width: 900,
    html: render<string>((h) =>
      h.div.class("ed-board ed-figure").attr("aria-label", picture.title).children(
        Plane.plane({ picture, pressed, hover, onMark: (id) => (id === pressed ? "" : id), onHover: (id) => id ?? "" }, h)
      ) as unknown as ReturnType<typeof Elements.element<string>>
    )
  })
  const line = picture.marks.find((mark) => mark.role === "line" && mark.press === true)?.id
  all.push(plane("plane", "node:site", "node:label"), plane("plane-pinned", "node:site", undefined), plane("plane-hovered", undefined, line))
  return all
})

/**
 * What Chrome runs on the page: every board put in at once, then every element's style in each section, and each
 * selector's count across them.
 */
const SCRIPT = `
const boards = document.getElementById("boards");
boards.replaceWith(boards.content);
const props = [
  "display", "visibility", "opacity", "color", "font-family", "font-size", "font-weight", "font-style", "line-height",
  "letter-spacing", "text-align", "white-space", "text-decoration-line", "text-transform", "border-top-width",
  "border-top-style", "border-top-color", "border-left-width", "border-left-style", "border-left-color", "border-radius",
  "background-color", "background-image", "box-shadow", "padding-top", "padding-right", "padding-bottom",
  "padding-left", "margin-top", "margin-right", "margin-bottom", "margin-left", "position", "top", "left", "right",
  "bottom", "width", "height", "z-index", "overflow-x", "overflow-y", "cursor", "pointer-events", "user-select",
  "touch-action", "transition-property", "transition-duration", "animation-name", "fill", "fill-opacity", "stroke",
  "stroke-width", "stroke-opacity", "stroke-dasharray", "outline-style", "outline-width", "outline-color",
  "outline-offset", "transform", "filter", "mix-blend-mode", "isolation", "contain", "grid-template-columns",
  "align-content", "place-items", "gap"
];
const out = { cases: {}, rules: [] };
const sections = [...document.querySelectorAll("section[data-case]")];
for (const section of sections) {
  const rows = [];
  let index = 0;
  const top = section.getBoundingClientRect().y;
  for (const el of section.querySelectorAll("*")) {
    const style = getComputedStyle(el);
    let effective = 1;
    for (let at = el; at && at !== section; at = at.parentElement) effective *= parseFloat(getComputedStyle(at).opacity);
    const box = el.getBoundingClientRect();
    const row = {
      i: index++, tag: el.tagName.toLowerCase(), cls: el.getAttribute("class") || "", mark: el.getAttribute("data-mark") || "",
      effective: Math.round(effective * 1000) / 1000, box: [Math.round(box.x), Math.round(box.y - top), Math.round(box.width), Math.round(box.height)]
    };
    for (const p of props) row[p] = style.getPropertyValue(p);
    for (const pseudo of ["::before", "::after"]) {
      const content = getComputedStyle(el, pseudo).getPropertyValue("content");
      if (content !== "none" && content !== "normal") row[pseudo] = content;
    }
    rows.push(row);
  }
  out.cases[section.getAttribute("data-case")] = rows;
}
const split = (text) => {
  const parts = [];
  let depth = 0, at = 0, quote = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote !== "") {
      if (c === "\\\\") i++;
      else if (c === quote) quote = "";
    }
    else if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) { parts.push(text.slice(at, i).trim()); at = i + 1; }
  }
  parts.push(text.slice(at).trim());
  return parts;
};
const strip = (selector) => selector
  .replace(/:not\\(:(hover|focus-visible|focus|active)\\)/g, "")
  .replace(/::?(before|after)/g, "")
  .replace(/:(hover|focus-visible|focus-within|focus|active)/g, "");
const walk = (rules, where) => {
  for (const rule of rules) {
    if (rule.selectorText !== undefined) {
      for (const selector of split(rule.selectorText)) {
        let count = 0, invalid = false;
        try {
          const plain = strip(selector);
          for (const section of sections) count += section.querySelectorAll(plain).length + (section.matches(plain) ? 1 : 0);
        } catch (error) {
          invalid = true;
        }
        out.rules.push({ where, selector, count, invalid, style: rule.style.cssText.slice(0, 160) });
      }
    } else if (rule.cssRules !== undefined) {
      walk(rule.cssRules, (where ? where + " " : "") + (rule.conditionText ?? rule.media?.mediaText ?? rule.constructor.name));
    }
  }
};
walk(document.styleSheets[0].cssRules, "");
document.getElementById("out").textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out))));
`

/** A selector of the stylesheet: where it is (its media or supports rule), how many elements it matches, and whether Chrome could count it. */
type Rule = Readonly<{ where: string; selector: string; count: number; invalid: boolean; style: string }>
type Report = Readonly<{ cases: Readonly<Record<string, ReadonlyArray<unknown>>>; rules: ReadonlyArray<Rule> }>

const command = Command.make(
  "probe-css",
  {
    report: Argument.String("report"),
    stylesheet: Argument.String("stylesheet").pipe(Argument.optional)
  },
  Effect.fnUntraced(function*({ report, stylesheet: rawStylesheet }) {
    const [fs, path, spawner, chrome, fallbackSheet] = yield* Effect.all([
      FileSystem.FileSystem,
      Path.Path,
      ChildProcessSpawner.ChildProcessSpawner,
      Config.String("CHROME").pipe(Config.withDefault(DEFAULT_CHROME)),
      defaultStylesheet
    ])
    const stylesheet = Option.getOrElse(rawStylesheet, () => fallbackSheet)
    const [css, allCases] = yield* Effect.zip(fs.readFileString(stylesheet), cases())
    const sections = allCases.map((each) => `<section data-case="${each.name}" style="width:${each.width}px">${each.html}</section>`).join("")
    const page = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style><style>body{margin:0;font-family:sans-serif}section{margin:0 0 24px;position:relative}.page-card{font-size:14px}</style></head><body><template id="boards">${sections}</template><pre id="out"></pre><script>${SCRIPT}</script></body></html>`
    const beside = report.replace(/(\.json)?$/, ".html")
    yield* fs.writeFileString(beside, page)
    const { stdout, stderr } = yield* Effect.scoped(Effect.gen(function*() {
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "probe-css-" })
      const file = path.join(dir, "probe.html")
      yield* fs.writeFileString(file, page)
      const handle = yield* spawner.spawn(ChildProcess.make(chrome, [
        "--headless=new", "--disable-gpu", "--no-first-run",
        `--user-data-dir=${path.join(dir, "profile")}`,
        "--window-size=1200,900", "--virtual-time-budget=10000", "--dump-dom", `file://${file}`
      ]))
      const [outText, errText] = yield* Effect.zip(
        Stream.mkString(Stream.decodeText(handle.stdout)),
        Stream.mkString(Stream.decodeText(handle.stderr)),
        { concurrent: true }
      )
      yield* handle.exitCode
      return { stdout: outText, stderr: errText }
    }))
    const encoded = /<pre id="out">([^<]*)<\/pre>/.exec(stdout)?.[1]
    if (encoded === undefined || encoded === "") return yield* Effect.fail(new Error(`Chrome gave no report:\n${stderr.slice(0, 2000)}`))
    const out: Report = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))
    yield* fs.writeFileString(report, JSON.stringify(out))
    const elements = Object.values(out.cases).reduce((sum, rows) => sum + rows.length, 0)
    yield* Console.log(`wrote ${report}, ${Object.keys(out.cases).length} boards, ${elements} elements and ${out.rules.length} selectors, and the page Chrome read as ${beside}`)
    const unmatched = out.rules.filter((rule) => rule.count === 0 && !rule.invalid)
    const uncounted = out.rules.filter((rule) => rule.invalid)
    const line = (rule: Rule): string => `  ${rule.where === "" ? "" : `[${rule.where}] `}${rule.selector}`
    yield* Console.log(`${unmatched.length} selectors match no board${unmatched.length === 0 ? "." : ":"}`)
    yield* Effect.forEach(unmatched, (rule) => Console.log(line(rule)), { discard: true })
    if (uncounted.length > 0) yield* Console.log(`${uncounted.length} selectors Chrome couldn't count:\n${uncounted.map(line).join("\n")}`)
  })
)

if (import.meta.main) {
  Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}
