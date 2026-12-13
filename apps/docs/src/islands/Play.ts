/**
 * The playground: text in (Mermaid, the line form, JSON or YAML), the drawing and its problems out, as you type.
 * The text, its format and its type live in the URL (`/play?format=mermaid&text=...`), written with
 * `Router.patchSearch`, so a sheet's "Open in the playground" link and a reload show the same text. A card on the
 * examples page names its example instead (`/play?example=<id>`): the loader fetches its text and writes it in the
 * address first (playExample.ts).
 *
 * Its first load carries none of it: the page is the server's until a reader first uses a control, or at once when
 * the URL asks for a text (islands/load.ts). Nor does it carry a type when it starts. The text it starts with is read
 * and drawn at build time (its forms and problems ride in the props); a type's reader and drawing load when a text
 * names that type (readers.ts), each once, from the build's generated entry (`Loaders`). Until a text's readers have
 * loaded, the output shows the last one read.
 */
import type * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import { Responsive } from "effect-diagram/ui"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Command, Route, Router, UiSchema } from "effect/ui"
import type { Renderer } from "effect/ui"
import { BrowserRouter, Html, HtmlHydrate, HtmlServer } from "effect/ui/html"
import { formats } from "../Example.ts"
import type { Format } from "../Example.ts"
import { isKey, keys } from "../keys.ts"
import type { Key } from "../keys.ts"
import { wanted } from "../readers.ts"
import type * as PlayRead from "./PlayRead.ts"
import { type Out, Shown } from "./playTypes.ts"

const opt = Schema.optional(Schema.String)
const search = { text: opt, format: opt, type: opt }
/** The search parameters the playground reads: a URL that gives one a value starts it at once. */
export const searchKeys: ReadonlyArray<keyof typeof search> = ["text", "format", "type"]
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
  PickedStart: { type: Schema.String },
  FocusedText: {},
  Loaded: { failed: Schema.Boolean }
})

/** A type as the playground knows it before loading it: how a text names it, and its guide example. */
export const TypeInfo = Schema.Struct({
  words: Schema.Array(Schema.String),
  ignoreCase: Schema.Boolean,
  name: Schema.String,
  /** Its guide example in Mermaid, which "Start from a type's example" puts in the field. */
  start: Schema.String
})

const Props = Schema.Struct({
  route: PlayRoute,
  types: Schema.Record(Schema.Literals(keys), TypeInfo),
  /** The text the field starts with, read and drawn at build time: its format, its problems and its forms. */
  first: Schema.Struct({
    text: Schema.String,
    format: Schema.Literals(formats),
    problems: Schema.Array(Shown),
    forms: Schema.Array(Schema.Struct({ from: Schema.Finite, scene: Schema.Unknown }))
  })
})
type Props = typeof Props.Type

/** Where the browser loads the reading from, and each type's reader and drawing: the build's generated entry. */
export interface Loaders {
  readonly read: () => Promise<typeof PlayRead>
  // oxlint-disable-next-line typescript/no-explicit-any -- one record holds every type's codec
  readonly types: Readonly<Record<Key, () => Promise<{ readonly codec: Mermaid.Codec<any> }>>>
}

// pattern-exception: PAT-14 — a page has one playground, whose commands Effect UI builds once, at module level: `start` hands in the build's loaders, and the reading loads once, on first use
/* oxlint-disable effect-diagram/no-module-let */
let loaders: Loaders | undefined
let reader: typeof PlayRead | undefined
/* oxlint-enable effect-diagram/no-module-let */
// oxlint-disable-next-line typescript/no-explicit-any -- as `Loaders`
const have: Partial<Record<Key, Mermaid.Codec<any>>> = {}

/** Loads the reading and these types' readers, each once. */
const load = (want: ReadonlyArray<Key>): Promise<void> => {
  const l = loaders
  if (l === undefined) return Promise.reject(new Error("the playground has no loaders"))
  const types = Array.map(
    want,
    (k) => (have[k] === undefined ? l.types[k]().then((m) => (have[k] = m.codec)) : undefined)
  )
  return Promise.all([(reader === undefined ? l.read() : Promise.resolve(reader)).then((m) => (reader = m)), ...types])
    .then(() => undefined)
}

const ready = (want: ReadonlyArray<Key>): boolean =>
  reader !== undefined && Array.every(want, (k) => have[k] !== undefined)

const Load = Command.make(
  "PlayLoad",
  { args: { want: Schema.Array(Schema.Literals(keys)) }, mode: "switch" },
  ({ want }) =>
    Effect.tryPromise({ try: () => load(want), catch: () => "unloaded" }).pipe(Effect.match({
      onFailure: () => PlayMessage.Loaded({ failed: true }),
      onSuccess: () => PlayMessage.Loaded({ failed: false })
    }))
)

const formatNames: Readonly<Record<Format, string>> = {
  mermaid: "Mermaid",
  lines: "Line form",
  json: "JSON",
  yaml: "YAML"
}

const isFormat = (s: string | undefined): s is Format => (formats as ReadonlyArray<string>).includes(s ?? "")

/** What a route asks to read: its text (else the first), its format and its type, when they are ones we know. */
const asked = (props: Props, route: PlayRoute) => {
  const s = route.search
  const format = isFormat(s.format) ? s.format : undefined
  const type = s.type !== undefined && isKey(s.type) ? s.type : undefined
  const text = s.text ?? props.first.text
  return { text, format, type, first: s.text === undefined && format === undefined && type === undefined }
}

const wantOf = (props: Props, route: PlayRoute): ReadonlyArray<Key> => {
  const a = asked(props, route)
  return wanted(a.text, a.format, a.type, props.types)
}

// The build wrote each from a drawn Scene; as JSON it lost the brand, which a scene carries again here.
// oxlint-disable-next-line typescript/consistent-type-assertions -- the build wrote each from a drawn Scene
const scenesOf = (first: Props["first"]) =>
  Array.map(
    first.forms,
    (f) => ({ from: f.from, scene: { ...(f.scene as Scene.Scene), [Scene.TypeId]: Scene.TypeId } })
  )

// pattern-exception: PAT-14 — the last outcome shown, kept while a text's readers load: the view is a function of a Schema model, and an outcome holds a drawing, which no model can
// oxlint-disable-next-line effect-diagram/no-module-let
let last: Out | undefined

export const Play = Html.component({
  name: "Play",
  props: Props,
  model: Schema.Struct({ route: PlayRoute, loads: Schema.Finite, failed: Schema.Boolean }),
  message: PlayMessage
}).make({
  init: ($) => ({ route: $.props.route, loads: 0, failed: false }),
  update: ($, message) => {
    const patch = (p: Partial<Record<"text" | "format" | "type", string | undefined>>) =>
      $.run(Router.patchSearch(PlayRoute, $.model.route, p).pipe(Command.asNoop))
    return PlayMessage.match(message, {
      ChangedRoute: ({ route }) => {
        const step = $.evolve({ route: () => route, failed: () => false })
        const want = wantOf($.props, route)
        return asked($.props, route).first || ready(want) ? step : step.run(Load.make({ want }))
      },
      EditedText: ({ text }) => patch({ text }),
      PickedFormat: ({ format }) => patch({ format: format === "" ? undefined : format }),
      PickedType: ({ type }) => patch({ type: type === "" ? undefined : type }),
      PickedStart: ({ type }) =>
        patch({ text: isKey(type) ? $.props.types[type].start : undefined, format: "mermaid", type: undefined }),
      // Loads the readers before the first keystroke needs them.
      FocusedText: () => {
        const want = wantOf($.props, $.model.route)
        return ready(want) ? $.model : $.run(Load.make({ want }))
      },
      Loaded: ({ failed }) => $.evolve({ loads: (n) => n + 1, failed: () => failed })
    })
  },
  subscriptions: ({ model }) => [
    Router.subscription(PlayRoute, model.route, (route) => PlayMessage.ChangedRoute({ route }))
  ],
  view: (h, model) => {
    const { first, types } = h.props
    const s = model.route.search
    const a = asked(h.props, model.route)
    // The page serves the text with a newline after it, which the browser's first render takes away. Hydration
    // skips writing a textarea's value that equals what the page shows, then drops the served text, which empties
    // the field (an Effect UI issue in docs/archive/NOTES.md); a value that differs is written and kept.
    const shown = typeof document === "undefined" ? `${a.text}\n` : a.text
    const want = wanted(a.text, a.format, a.type, types)
    const firstOut: Out = {
      format: first.format,
      problems: first.problems,
      draw: (h) => Responsive(h, scenesOf(first), { scheme: "auto" })
    }
    const out: Out = a.first
      ? firstOut
      : reader !== undefined && ready(want)
      ? (last = reader.outcome(have, types, a.text, a.format, a.type))
      : model.failed
      ? { format: a.format ?? "mermaid", problems: [], nothing: "Nothing drawn: its reader did not load." }
      : last ?? firstOut
    const errors = Array.filter(out.problems, (p) => p.severity === "error").length
    return h.div.attrs({ class: "play" }).children(
      h.div.attrs({ class: "editor" }).children(
        h.div.attrs({ class: "controls" }).children(
          h.select.attrs({ "aria-label": "Format" }).value(s.format ?? "")
            .on("change", ({ value }) => PlayMessage.PickedFormat({ format: value }))
            .children(
              h.option.attr("value", "").children(`${formatNames[out.format]}, by its first line`),
              ...Array.map(formats, (f) => h.option.key(f).attr("value", f).children(formatNames[f]))
            ),
          h.select.attrs({ "aria-label": "Type of a JSON or YAML text" }).value(s.type ?? "")
            .on("change", ({ value }) => PlayMessage.PickedType({ type: value }))
            .children(
              h.option.attr("value", "").children("Type from the text"),
              ...Array.map(keys, (k) => h.option.key(k).attr("value", k).children(types[k].name))
            ),
          h.select.attrs({ "aria-label": "Start from a type's example" }).value("")
            .on("change", ({ value }) => PlayMessage.PickedStart({ type: value }))
            .children(
              h.option.attr("value", "").children("Start from a type's example"),
              ...Array.map(keys, (k) => h.option.key(k).attr("value", k).children(types[k].name))
            )
        ),
        h.textarea.attrs({
          class: "text",
          "aria-label": "Diagram text",
          spellcheck: "false",
          autocomplete: "off",
          rows: "18"
        }).value(shown).on("input", ({ value }) => PlayMessage.EditedText({ text: value }))
          .on("focus", () => PlayMessage.FocusedText())
      ),
      h.div.attrs({ class: "out" }).children(
        h.figure.attrs({ class: "drawing" }).children(
          out.draw === undefined
            ? h.p.attrs({ class: "nothing" }).children(out.nothing ?? "Nothing drawn: the text does not read.")
            : out.draw(h)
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
            ...Array.map(
              out.problems.slice(0, 40),
              (p, i) =>
                h.li.key(`${i}`).attrs({ class: `sev-${p.severity}` }).children(
                  h.code(p.code),
                  ` ${p.at === "" ? "" : `${p.at}: `}${p.message}`,
                  p.line === undefined ? "" : ` (line ${p.line})`,
                  p.fix === undefined ? "" : ` Fix: ${p.fix}.`
                )
            )
          )
        )
      )
    )
  }
})

/** The server render, at `/play` with no query (the prerender), from what the build read and drew. */
export const render = (key: string, props: Omit<Props, "route">) =>
  HtmlServer.renderToHtml(Play, { ...props, route: PlayRoute.Play({ search: {} }) }, {
    budget: 0,
    key,
    includeProps: true,
    static: true
    // @effect-diagnostics-next-line strictEffectProvide:off -- the build's entry point renders each island once
  }).pipe(Effect.provide(Router.static({ routes: PlayRoute, url: "/play" })))

/**
 * Hydrates the playground at whatever query the URL has, calling `live` once it has adopted the page. A URL that
 * asks for a text loads its readers first, so the first render draws it; the page keeps the server's nodes
 * meanwhile. At the first text, its readers load beside the hydration: a reader who started it is about to type.
 */
export const start = (from: Loaders) => (place: HTMLElement, state: unknown, live: () => void): void => {
  loaders = from
  // oxlint-disable-next-line typescript/consistent-type-assertions -- the server wrote it with serializeState
  const s = state as Renderer.State
  const props = Effect.zipWith(
    HtmlHydrate.decodeProps(Play, s),
    Router.props(PlayRoute),
    (p, { route }) => ({ ...p, route })
  ).pipe(
    Effect.tap((p) => {
      const loading = load(wantOf(p, p.route)).catch(() => undefined)
      return asked(p, p.route).first ? Effect.void : Effect.promise(() => loading)
    })
  )
  Effect.gen(function*() {
    const root = yield* HtmlHydrate.hydrateEffect(Play, props, place, s)
    yield* root.adopted
    live()
    return yield* Effect.never
  }).pipe(
    Effect.scoped,
    Effect.provide(BrowserRouter.layer({ routes: PlayRoute, focus: false, scroll: false })),
    Effect.runFork
  )
}
