/**
 * An example's live timing (perf-layout-budgets): a button lays out the time gate's graphs in the reader's browser
 * with the code the sheet shows (examples/code/perf-layout-budgets.ts), each size its runs on fresh copies, one size
 * after another, and the table sets each median beside the gate's limit and the bench's own figure. It starts on
 * first use (islands/load.ts): the page carries none of its code, nor the graphs, until a reader presses the button,
 * and a press made while it loads is pressed again once it is live.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { Command, UiSchema } from "effect/ui"
import type { Renderer } from "effect/ui"
import { Html, HtmlHydrate, HtmlServer } from "effect/ui/html"
import { clockStep, type Graph, medianMs } from "../../examples/code/perf-layout-budgets.ts"
import type { Example } from "../Example.ts"

const Row = Schema.Struct({
  nodes: Schema.Finite,
  edges: Schema.Finite,
  runs: Schema.Finite,
  /** The most the time gate allows: `ratio` times the size's quiet figure. */
  limitMs: Schema.Finite,
  /** The bench's median on its machine. */
  benchMs: Schema.Finite,
  graph: Schema.Unknown
})
const Props = Schema.Struct({ rows: Schema.Array(Row), bench: Schema.String })
type Props = typeof Props.Type

const TimingMessage = UiSchema.TaggedEnum({
  Pressed: {},
  Timed: { index: Schema.Finite, ms: Schema.Finite, step: Schema.Finite }
})

const TimeOne = Command.make(
  "TimingTime",
  { args: { index: Schema.Finite, runs: Schema.Finite, graph: Schema.Unknown } },
  // oxlint-disable-next-line typescript/consistent-type-assertions -- the build wrote each from the fixture's graphs
  ({ graph, index, runs }) =>
    Effect.sync(() => TimingMessage.Timed({ index, ms: medianMs(graph as Graph, runs), step: clockStep() }))
)

/** Milliseconds to three significant figures: 0.5, 0.097, 1.26. */
const ms = (x: number): string => String(globalThis.Number(x.toPrecision(3)))

export const Timing = Html.component({
  name: "Timing",
  props: Props,
  model: Schema.Struct({
    times: Schema.Array(Schema.NullOr(Schema.Finite)),
    step: Schema.NullOr(Schema.Finite),
    running: Schema.Boolean
  }),
  message: TimingMessage
}).make({
  init: ($) => ({ times: Array.map($.props.rows, () => null), step: null, running: false }),
  update: ($, message) =>
    TimingMessage.match(message, {
      Pressed: () => {
        const first = $.props.rows[0]
        if ($.model.running || first === undefined) return $.model
        return $.evolve({ times: () => Array.map($.props.rows, () => null), running: () => true })
          .run(TimeOne.make({ index: 0, runs: first.runs, graph: first.graph }))
      },
      Timed: ({ index, ms, step }) => {
        const next = $.props.rows[index + 1]
        const done = $.evolve({
          times: (times) => Array.map(times, (t, i) => (i === index ? ms : t)),
          step: () => step,
          running: () => next !== undefined
        })
        return next === undefined
          ? done
          : done.run(TimeOne.make({ index: index + 1, runs: next.runs, graph: next.graph }))
      }
    }),
  view: (h, model) => {
    const { bench, rows } = h.props
    const over = Array.map(Array.filter(rows, (r, i) => (model.times[i] ?? 0) > r.limitMs), (r) => `${r.nodes} nodes`)
    const finished = !model.running && Array.every(model.times, (t) => t !== null)
    return h.div.attrs({ class: "timing" }).children(
      h.button.attrs({ type: "button", class: "btn" }).on("click", () => TimingMessage.Pressed()).children(
        model.running ? "Timing" : "Time it in this browser"
      ),
      h.table.attrs({ class: "problems" }).children(
        h.thead(h.tr(h.th("Nodes"), h.th("Edges"), h.th("Runs"), h.th("Limit"), h.th(bench), h.th("This browser"))),
        h.tbody(
          ...Array.map(rows, (r, i) => {
            const t = model.times[i]
            return h.tr.key(`${r.nodes}`).children(
              h.td(`${r.nodes}`),
              h.td(`${r.edges}`),
              h.td(`${r.runs}`),
              h.td(`${ms(r.limitMs)} ms`),
              h.td(`${ms(r.benchMs)} ms`),
              h.td(t === null || t === undefined ? "" : `${ms(t)} ms`)
            )
          })
        )
      ),
      h.p.attrs({ "aria-live": "polite" }).children(
        !finished
          ? ""
          : `${over.length === 0 ? "Every size within its limit." : `Over its limit at ${Array.join(over, " and ")}.`}${
            model.step !== null && model.step >= 0.05
              ? ` This browser's clock steps by ${ms(model.step)} ms, so a figure near a step is rough.`
              : ""
          }`
      )
    )
  }
})

const parse = Schema.decodeResult(Schema.fromJsonString(Schema.Unknown))
/** The time gate (layout-budgets.json): its ratio, and each size's graph, runs and quiet figure. */
const decodeGate = /*#__PURE__*/ Schema.decodeUnknownResult(Schema.Struct({
  ratio: Schema.Finite,
  rows: Schema.Array(Schema.Struct({
    nodes: Schema.Finite,
    runs: Schema.Finite,
    quietMs: Schema.Finite,
    graph: Schema.Unknown
  }))
}))
/** The bench (layout-ms.json): its machine, and each size's median. */
const decodeMeasured = /*#__PURE__*/ Schema.decodeUnknownResult(Schema.Struct({
  machine: Schema.Struct({ cpu: Schema.String, bun: Schema.String }),
  rows: Schema.Array(Schema.Struct({ nodes: Schema.Finite, medianMs: Schema.Finite }))
}))
/** A graph's edges, counted for the table. */
const decodeEdges = /*#__PURE__*/ Schema.decodeUnknownResult(Schema.Struct({ edges: Schema.Array(Schema.Unknown) }))

/** The table's rows from the example's data: the gate's graphs and limits, and the bench's medians. */
export const propsOf = (e: Example): Props => {
  const file = (name: string) => {
    const d = Array.findFirst(e.data ?? [], (x) => x.file === name)
    if (Option.isNone(d)) throw new Error(`example ${e.id}: no ${name} for its timing`)
    return Result.getOrThrow(parse(d.value.text))
  }
  const gate = Result.getOrThrow(decodeGate(file("layout-budgets.json")))
  const measured = Result.getOrThrow(decodeMeasured(file("layout-ms.json")))
  return {
    bench: `Bun, ${measured.machine.cpu}`,
    rows: Array.map(gate.rows, (r) => {
      const bench = Array.findFirst(measured.rows, (m) => m.nodes === r.nodes)
      if (Option.isNone(bench)) throw new Error(`example ${e.id}: the bench has no figure at ${r.nodes} nodes`)
      return {
        nodes: r.nodes,
        edges: Result.getOrThrow(decodeEdges(r.graph)).edges.length,
        runs: r.runs,
        limitMs: Number.round(r.quietMs * gate.ratio, 3),
        benchMs: bench.value.medianMs,
        graph: r.graph
      }
    })
  }
}

/** The server render, from the example's data: the table with the browser's column empty. */
export const render = (key: string, e: Example) =>
  HtmlServer.renderToHtml(Timing, propsOf(e), { budget: 0, key, includeProps: true, static: true })

/** Hydrates the timing from its server state, calling `live` once it has adopted the page. */
export const start = (place: HTMLElement, state: unknown, live: () => void): void => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- the server wrote it with serializeState
  const s = state as Renderer.State
  Effect.gen(function*() {
    const root = yield* HtmlHydrate.hydrateEffect(Timing, HtmlHydrate.decodeProps(Timing, s), place, s)
    yield* root.adopted
    live()
    return yield* Effect.never
  }).pipe(Effect.scoped, Effect.runFork)
}
