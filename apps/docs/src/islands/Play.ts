/**
 * The playground: text in (Mermaid, the line form, JSON or YAML), the drawing and its problems out, as you type.
 * The text, its format and its type live in the URL (`/play?format=mermaid&text=...`), written with
 * `Router.patchSearch`, so a sheet's "Open in the playground" link and a reload show the same text.
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import type * as Problem from "effect-diagram/Problem"
import { Figure } from "effect-diagram/ui"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { Command, Route, Router, UiSchema } from "effect/ui"
import type { Renderer } from "effect/ui"
import { BrowserRouter, Html, HtmlHydrate, HtmlServer } from "effect/ui/html"
import { formats } from "../Example.ts"
import type { Format } from "../Example.ts"
import { detect, read } from "../read.ts"
import type { Read } from "../read.ts"
import { codecs, isKey, keys } from "../types.ts"
import type { Key } from "../types.ts"

const opt = Schema.optional(Schema.String)
const search = { text: opt, format: opt, type: opt }
export const PlayRoute = Route.union({
  Play: Route.make("/play", { search }),
  PlayFile: Route.make("/play.html", { search })
})
type PlayRoute = typeof PlayRoute.Type

const PlayMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: PlayRoute },
  EditedText: { text: Schema.String },
  PickedFormat: { format: Schema.String },
  PickedType: { type: Schema.String },
  PickedStart: { type: Schema.String }
})

/** The text a reader starts from: the flowchart's own guide example, in Mermaid. */
export const start = (key: Key = "flowchart"): string => {
  const c = codecs[key]
  return Mermaid.write(c)(c.diagram.guide.example).text
}

interface Outcome {
  readonly read: Read | undefined
  readonly model: unknown
  readonly problems: ReadonlyArray<Problem.Problem>
}

let last: { readonly key: string; readonly outcome: Outcome } | undefined
/** Read and salvaged once per distinct text, format and type: the view runs on every render. */
const outcomeOf = (text: string, format: Format, type: Key | undefined): Outcome => {
  const key = `${format}\u0000${type ?? ""}\u0000${text}`
  if (last?.key === key) return last.outcome
  const r = read(format, text, type)
  const outcome: Outcome = Result.isFailure(r)
    ? { read: undefined, model: undefined, problems: r.failure }
    : (() => {
      const salvaged = Diagram.salvage(r.success.diagram)(r.success.model)
      return {
        read: r.success,
        model: salvaged.model,
        problems: [...r.success.problems, ...salvaged.problems]
      }
    })()
  last = { key, outcome }
  return outcome
}

const formatNames: Readonly<Record<Format, string>> = {
  mermaid: "Mermaid",
  lines: "Line form",
  json: "JSON",
  yaml: "YAML"
}

const isFormat = (s: string | undefined): s is Format => (formats as ReadonlyArray<string>).includes(s ?? "")

export const Play = Html.component({
  name: "Play",
  props: Schema.Struct({ route: PlayRoute }),
  model: Schema.Struct({ route: PlayRoute }),
  message: PlayMessage
}).make({
  init: ($) => ({ route: $.props.route }),
  update: ($, message) => {
    const patch = (p: Partial<Record<"text" | "format" | "type", string | undefined>>) =>
      $.run(Router.patchSearch(PlayRoute, $.model.route, p).pipe(Command.asNoop))
    return PlayMessage.match(message, {
      ChangedRoute: ({ route }) => ({ route }),
      EditedText: ({ text }) => patch({ text }),
      PickedFormat: ({ format }) => patch({ format: format === "" ? undefined : format }),
      PickedType: ({ type }) => patch({ type: type === "" ? undefined : type }),
      PickedStart: ({ type }) =>
        patch({ text: isKey(type) ? start(type) : undefined, format: "mermaid", type: undefined })
    })
  },
  subscriptions: ({ model }) => [
    Router.subscription(PlayRoute, model.route, (route) => PlayMessage.ChangedRoute({ route }))
  ],
  view: (h, model) => {
    const s = model.route.search
    const text = s.text ?? start()
    // The page serves the text with a newline after it, which the browser's first render takes away. Hydration
    // skips writing a textarea's value that equals what the page shows, then drops the served text, which empties
    // the field (an Effect UI issue in NOTES.md); a value that differs is written and kept.
    const shown = typeof document === "undefined" ? `${text}\n` : text
    const format: Format = isFormat(s.format) ? s.format : detect(text)
    const type = isKey(s.type ?? "") ? (s.type as Key) : undefined
    const out = outcomeOf(text, format, type)
    const errors = out.problems.filter((p) => p.severity === "error").length
    return h.div.attrs({ class: "play" }).children(
      h.div.attrs({ class: "editor" }).children(
        h.div.attrs({ class: "controls" }).children(
          h.select.attrs({ "aria-label": "Format" }).value(s.format ?? "")
            .on("change", ({ value }) => PlayMessage.PickedFormat({ format: value }))
            .children(
              h.option.attr("value", "").children(`${formatNames[format]}, by its first line`),
              ...formats.map((f) => h.option.key(f).attr("value", f).children(formatNames[f]))
            ),
          h.select.attrs({ "aria-label": "Type of a JSON or YAML text" }).value(s.type ?? "")
            .on("change", ({ value }) => PlayMessage.PickedType({ type: value }))
            .children(
              h.option.attr("value", "").children("Type from the text"),
              ...keys.map((k) => h.option.key(k).attr("value", k).children(codecs[k].diagram.name))
            ),
          h.select.attrs({ "aria-label": "Start from a type's example" }).value("")
            .on("change", ({ value }) => PlayMessage.PickedStart({ type: value }))
            .children(
              h.option.attr("value", "").children("Start from a type's example"),
              ...keys.map((k) => h.option.key(k).attr("value", k).children(codecs[k].diagram.name))
            )
        ),
        h.textarea.attrs({
          class: "text",
          "aria-label": "Diagram text",
          spellcheck: "false",
          autocomplete: "off",
          rows: "18"
        }).value(shown).on("input", ({ value }) => PlayMessage.EditedText({ text: value }))
      ),
      h.div.attrs({ class: "out" }).children(
        h.figure.attrs({ class: "drawing" }).children(
          out.read === undefined
            ? h.p.attrs({ class: "nothing" }).children("Nothing drawn: the text does not read.")
            : Figure(h, out.read.diagram, out.model, { scheme: "auto" })
        ),
        h.section.attrs({ class: "problems-out", "aria-live": "polite" }).children(
          h.h2(
            out.problems.length === 0
              ? "No problems"
              : `${out.problems.length} problem${out.problems.length === 1 ? "" : "s"}, ${errors} error${
                errors === 1 ? "" : "s"
              }`
          ),
          h.ul(
            ...out.problems.slice(0, 40).map((p, i) =>
              h.li.key(`${i}`).attrs({ class: `sev-${p.severity}` }).children(
                h.code(p.code),
                ` ${p.at === "" ? "" : `${p.at}: `}${p.message}`,
                p.span === undefined ? "" : ` (line ${p.span.line})`,
                p.fix === undefined || p.fix.length === 0
                  ? ""
                  : ` Fix: ${p.fix.map((op) => op.description ?? `${op.op} ${op.path}`).join("; ")}.`
              )
            )
          )
        )
      )
    )
  }
})

export const render = (key: string) =>
  HtmlServer.renderToHtml(Play, { route: PlayRoute.Play({ search: {} }) }, {
    budget: 0,
    key,
    static: true
    // @effect-diagnostics-next-line strictEffectProvide:off -- the build's entry point renders each island once
  }).pipe(Effect.provide(Router.static({ routes: PlayRoute, url: "/play" })))

export const hydrate = (container: Element, state: Renderer.State): void => {
  HtmlHydrate.hydrate(Play, Router.props(PlayRoute), container, state).pipe(
    Layer.provide(BrowserRouter.layer({ routes: PlayRoute, focus: false, scroll: false })),
    Layer.launch,
    Effect.runFork
  )
}
