// MAP.md's drag budget, the pure part: a start under 50 ms at 100 candidates, and a step under 2 ms. A start is
// the spec made and pressed, every candidate probed; a step is one Drag.move. Each is a median of runs, as rule
// 12 says a time gates. A prepared start is a press after Drag.prepare has run to its end, as a board runs it while
// the pointer is over the part; a frame is a step and its preview, and the worst frame the slowest of them. The plan's frame is one in a real
// browser with the CPU slowed four times, which bench/frames.ts times; this measures the core in Bun on its own,
// so a board has its share left.
//
// The hundred-node flowchart's start missed the budget until step 6, and the drag wasn't what cost: a probe on gpu,
// 2026-11-21, found 99% of it in the type's own draw, one whole layout of a hundred nodes for each candidate (1.5 to
// 1.9 ms each, 184 states for a node and 296 for a line, every one a different state). The drag's own share is a few
// milliseconds. A board prepares while the pointer is over the part, so its press is the prepared start, under 1 ms.
// Since step 6 a node's candidates are probed by the type's placement without paint (`Type.place`), as a board's
// drag probes them (`Board.placer`), its cards placed and no line run; a line, which a placement doesn't run, is
// still drawn for each.
//
//   bun bench/drag.ts                       every input, as a table
//   bun run bench --check --only drag       each input's start and step held to budgets.json, as `bun run bench` holds them
import { Option } from "effect"
import { EXAMPLES } from "../examples/drag/index.ts"
import type { Diagram } from "../src/model/Diagram.ts"
import * as Mark from "../src/model/Mark.ts"
import type { Point } from "../src/model/Mark.ts"
import { errors } from "../src/model/Problem.ts"
import * as PictureOps from "../src/picture/Picture.ts"
import { Drag } from "../src/drag/index.ts"
import * as Flowchart from "../src/types/Flowchart.ts"
import budgets from "./budgets.json" with { type: "json" }

/** The drag a page gives a flowchart: its own moves, then its Schema's. */
const DRAG = Drag.of(Flowchart)

const RUNS = budgets.drag.runs
const MOVES = 40

const LANES = ["a", "b", "c", "d"]

/** A columns diagram of four lanes of 25 nodes in a chain, each a step. */
export const hundred: Diagram = {
  title: "A hundred nodes",
  lanes: LANES.map((id) => ({ id, label: id.toUpperCase() })),
  nodes: Array.from({ length: 100 }, (_, index) => ({ id: `n${index}`, label: `Node ${index}`, lane: LANES[index % 4]! })),
  edges: Array.from({ length: 99 }, (_, index) => ({ from: `n${index}`, to: `n${index + 1}` })),
  steps: Array.from({ length: 100 }, (_, index) => ({ nodes: [`n${index}`], note: `Node ${index}.` })),
  layout: { type: "columns" }
}

const median = (values: ReadonlyArray<number>): number => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? NaN
}

type Subject<S> = Readonly<{
  draw: (state: S) => Mark.Picture
  drag: (state: S, part: string) => Drag.Spec<S> | undefined
  check?: ((state: S) => boolean) | undefined
  place?: Drag.Context<S>["place"]
}>

export type Row = Readonly<{ input: string; candidates: number; start: number; prepared: number; step: number; frame: number; worst: number }>

/** A drag's start and steps, timed: the spec made and pressed afresh each run, then moved along a line. */
const time = <S>(input: string, subject: Subject<S>, state: S, part: string, by: Point): Row => {
  const picture = subject.draw(state)
  const mark = PictureOps.find(picture, part)
  if (mark === undefined) throw new Error(`${input}: no ${part}`)
  const from = Mark.middle(mark)
  const pressed = () => {
    const spec = subject.drag(state, part)
    if (spec === undefined) throw new Error(`${input}: ${part} doesn't drag`)
    return Drag.press(spec, { draw: subject.draw, part, anchor: { x: 0.5, y: 0.5 }, start: state, check: subject.check, drag: subject.drag, place: subject.place })
  }
  pressed()
  const starts: Array<number> = []
  const steps: Array<number> = []
  const frames: Array<number> = []
  let candidates = 0
  // The starts in a run of their own, then the steps, so one's garbage isn't timed in the other.
  for (let run = 0; run < RUNS; run++) {
    const begun = performance.now()
    const held = pressed()
    starts.push(performance.now() - begun)
    candidates = Drag.targets(held.memory).length
  }
  // A press a preparation came before: the spec made afresh and prepared to its end untimed, then pressed.
  const prepared: Array<number> = []
  for (let run = 0; run < RUNS; run++) {
    const spec = subject.drag(state, part)
    if (spec === undefined) throw new Error(`${input}: ${part} doesn't drag`)
    const context = { draw: subject.draw, part, anchor: { x: 0.5, y: 0.5 }, start: state, check: subject.check, drag: subject.drag, place: subject.place }
    for (const work = Drag.prepare(spec, context); work.next().done !== true;);
    const begun = performance.now()
    Drag.press(spec, context)
    prepared.push(performance.now() - begun)
  }
  for (let run = 0; run < RUNS; run++) {
    let held = pressed()
    for (let index = 1; index <= MOVES; index++) {
      const pointer = { x: from.x + by.x * (index / MOVES), y: from.y + by.y * (index / MOVES) }
      const moved0 = performance.now()
      const moved = Drag.move(held, pointer)
      const moved1 = performance.now()
      moved.step.preview()
      const moved2 = performance.now()
      steps.push(moved1 - moved0)
      frames.push(moved2 - moved0)
      held = moved.held
    }
  }
  return { input, candidates, start: median(starts), prepared: median(prepared), step: median(steps), frame: median(frames), worst: Math.max(...frames) }
}

/**
 * A flowchart as a board drags it: drawn by its type, each state's drawing kept as a board keeps it, so a press
 * finds the state on screen drawn, and a press on a part makes the spec the derived drag gives it. A candidate is
 * probed by its placement without paint, each state's kept as the board keeps it (`Board.placer`).
 */
const flowchart = (): Subject<Diagram> => {
  const drawings = new WeakMap<Diagram, Mark.Picture>()
  const draw = (state: Diagram): Mark.Picture => {
    const known = drawings.get(state)
    if (known !== undefined) return known
    const picture = Flowchart.type.draw(state)
    drawings.set(state, picture)
    return picture
  }
  const drag = (state: Diagram, part: string): Drag.Spec<Diagram> | undefined => {
    const mark = PictureOps.find(draw(state), part)
    return mark === undefined ? undefined : Option.getOrUndefined(Drag.spec(DRAG, state, mark))
  }
  const placements = new WeakMap<Diagram, Mark.Picture>()
  const place = (state: Diagram, part: string): Mark.Mark | undefined => {
    const known = placements.get(state)
    const placed = known ?? Flowchart.type.place?.(state) ?? draw(state)
    if (known === undefined) placements.set(state, placed)
    return PictureOps.find(placed, part)
  }
  return { draw, drag, check: (state) => errors(Flowchart.type.check(state)).length === 0, place }
}

/** Every input timed: a hundred nodes' flowchart dragged by a node and by a line, and each of dragology's examples by its first part that drags. */
export const rows = (): ReadonlyArray<Row> => [
  time("move a node, 100 nodes", flowchart(), hundred, "node:n41", { x: 360, y: 200 }),
  time("move a line, 100 nodes", flowchart(), hundred, "edge:n40>n41", { x: 360, y: 200 }),
  ...EXAMPLES.flatMap((example) => {
    const part = example.draw(example.initial).marks.find((mark) => mark.press === true && example.drag(example.initial, mark.id) !== undefined)
    return part === undefined ? [] : [time(example.title, { draw: example.draw, drag: example.drag, check: example.check }, example.initial, part.id, { x: 90, y: 60 })]
  })
]

if (import.meta.main) {
  const pad = (text: string, width: number): string => text.padEnd(width)
  console.log(`${pad("input", 38)}${pad("candidates", 12)}${pad("start ms", 10)}${pad("prepared", 10)}${pad("step ms", 10)}${pad("frame ms", 10)}worst ms`)
  for (const row of rows()) {
    console.log(
      `${pad(row.input, 38)}${pad(String(row.candidates), 12)}${pad(row.start.toFixed(2), 10)}${pad(row.prepared.toFixed(2), 10)}${pad(row.step.toFixed(3), 10)}${pad(row.frame.toFixed(2), 10)}${row.worst.toFixed(2)}`
    )
  }
  console.log(`\nMedians of ${RUNS} runs. A frame is a step and its preview drawn, which is the layout's time when the winner changes; the worst is the slowest.`)
}
