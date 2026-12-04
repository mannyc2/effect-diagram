/**
 * An example's live timing (perf-layout-budgets): a button lays out the time gate's graphs in the reader's browser
 * with the code the sheet shows (examples/code/perf-layout-budgets.ts), each size its runs on fresh copies, one size
 * after another, and the table sets each median beside the gate's limit and the bench's own figure. It starts on
 * first use (islands/load.ts): the page carries none of its code, nor the graphs, until a reader presses the button,
 * and a press made while it loads is pressed again once it is live.
 */
import * as Effect from "effect/Effect"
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
const ms = (x: number): string => String(Number(x.toPrecision(3)))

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
  init: ($) => ({ times: $.props.rows.map(() => null), step: null, running: false }),
  update: ($, message) =>
    TimingMessage.match(message, {
      Pressed: () => {
        const first = $.props.rows[0]
        if ($.model.running || first === undefined) return $.model
        return $.evolve({ times: () => $.props.rows.map(() => null), running: () => true })
          .run(TimeOne.make({ index: 0, runs: first.runs, graph: first.graph }))
      },
      Timed: ({ index, ms, step }) => {
        const next = $.props.rows[index + 1]
        const done = $.evolve({
          times: (times) => times.map((t, i) => (i === index ? ms : t)),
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
    const over = rows.filter((r, i) => (model.times[i] ?? 0) > r.limitMs).map((r) => `${r.nodes} nodes`)
    const finished = !model.running && model.times.every((t) => t !== null)
    return h.div.attrs({ class: "timing" }).children(
      h.button.attrs({ type: "button", class: "btn" }).on("click", () => TimingMessage.Pressed()).children(
        model.running ? "Timing" : "Time it in this browser"
      ),
      h.table.attrs({ class: "problems" }).children(
        h.thead(h.tr(h.th("Nodes"), h.th("Edges"), h.th("Runs"), h.th("Limit"), h.th(bench), h.th("This browser"))),
        h.tbody(
          ...rows.map((r, i) => {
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
          : `${over.length === 0 ? "Every size within its limit." : `Over its limit at ${over.join(" and ")}.`}${
            model.step !== null && model.step >= 0.05
              ? ` This browser's clock steps by ${ms(model.step)} ms, so a figure near a step is rough.`
              : ""
          }`
      )
    )
  }
})

const parse = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown))

/** The table's rows from the example's data: the gate's graphs and limits, and the bench's medians. */
export const propsOf = (e: Example): Props => {
  const file = (name: string) => {
    const d = e.data?.find((x) => x.file === name)
    if (d === undefined) throw new Error(`example ${e.id}: no ${name} for its timing`)
    return parse(d.text)
  }
  const gate = Schema.decodeUnknownSync(Schema.Struct({
    ratio: Schema.Finite,
    rows: Schema.Array(Schema.Struct({
      nodes: Schema.Finite,
      runs: Schema.Finite,
      quietMs: Schema.Finite,
      graph: Schema.Unknown
    }))
  }))(file("layout-budgets.json"))
  const edgesOf = Schema.decodeUnknownSync(Schema.Struct({ edges: Schema.Array(Schema.Unknown) }))
  const measured = Schema.decodeUnknownSync(Schema.Struct({
    machine: Schema.Struct({ cpu: Schema.String, bun: Schema.String }),
    rows: Schema.Array(Schema.Struct({ nodes: Schema.Finite, medianMs: Schema.Finite }))
  }))(file("layout-ms.json"))
  return {
    bench: `Bun, ${measured.machine.cpu}`,
    rows: gate.rows.map((r) => {
      const benchMs = measured.rows.find((m) => m.nodes === r.nodes)?.medianMs
      if (benchMs === undefined) throw new Error(`example ${e.id}: the bench has no figure at ${r.nodes} nodes`)
      return {
        nodes: r.nodes,
        edges: edgesOf(r.graph).edges.length,
        runs: r.runs,
        limitMs: Math.round(r.quietMs * gate.ratio * 1000) / 1000,
        benchMs,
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
