/**
 * The gallery: one search field (free words plus `type:` `from:` `feature:` `level:` `is:`), the type index and the
 * facets with counts, three views, and shelves when nothing is asked. The whole query lives in the URL, written
 * with `Router.patchSearch`; no Model holds a copy, so a link or a reload shows the same results.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { Command, Route, Router, UiSchema } from "effect/ui"
import type { Renderer } from "effect/ui"
import { BrowserRouter, Html, HtmlHydrate, HtmlServer } from "effect/ui/html"
import { counts, Entry, isFiltered, merge, results } from "../search.ts"
import type { Facet, Query } from "../search.ts"

const opt = Schema.optional(Schema.String)
const search = { q: opt, type: opt, from: opt, feature: opt, level: opt, is: opt, view: opt }

/** The search parameters the gallery reads: a URL with any of them hydrates the search at once (islands/load.ts). */
export const searchKeys: ReadonlyArray<keyof typeof search> = ["q", "type", "from", "feature", "level", "is", "view"]

/** The gallery's URL. No catch-all: links to other pages are not this Router's, so they load as pages. */
export const GalleryRoute = Route.union({
  Index: Route.make("/gallery", { search }),
  IndexFile: Route.make("/gallery.html", { search })
})
type GalleryRoute = typeof GalleryRoute.Type

const GalleryMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: GalleryRoute },
  UpdatedSearch: { text: Schema.String },
  PickedFacet: { facet: Schema.Literals(["type", "from", "feature", "level", "is"]), value: Schema.String },
  PickedView: { view: Schema.String },
  ClearedSearch: {}
})

/** How a source names itself in the facet and on a card. */
export const fromLabel: Readonly<Record<string, string>> = {
  own: "The library's own repository",
  spec: "A published specification",
  data: "A public dataset",
  docs: "A system's own documentation"
}

const typeName = (names: Readonly<Record<string, string>>, t: string) => names[t] ?? t
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`

export const Gallery = Html.component({
  name: "Gallery",
  props: Schema.Struct({
    route: GalleryRoute,
    entries: Schema.Array(Entry),
    /** Each type's display name by key, in the type index's order. */
    names: Schema.Record(Schema.String, Schema.String)
  }),
  model: Schema.Struct({ route: GalleryRoute }),
  message: GalleryMessage
}).make({
  init: ($) => ({ route: $.props.route }),
  update: ($, message) => {
    const patch = (p: Partial<Record<"q" | Facet | "view", string | undefined>>) =>
      $.run(Router.patchSearch(GalleryRoute, $.model.route, p).pipe(Command.asNoop))
    return GalleryMessage.match(message, {
      ChangedRoute: ({ route }) => ({ route }),
      UpdatedSearch: ({ text }) => patch({ q: text === "" ? undefined : text }),
      PickedFacet: ({ facet, value }) =>
        patch({ [facet]: value === "" || $.model.route.search[facet] === value ? undefined : value }),
      PickedView: ({ view }) => patch({ view: view === "cards" ? undefined : view }),
      ClearedSearch: () =>
        patch({
          q: undefined,
          type: undefined,
          from: undefined,
          feature: undefined,
          level: undefined,
          is: undefined
        })
    })
  },
  subscriptions: ({ model }) => [
    Router.subscription(GalleryRoute, model.route, (route) => GalleryMessage.ChangedRoute({ route }))
  ],
  view: (h, model) => {
    const { entries, names } = h.props
    const s = model.route.search
    const query: Query = merge(s.q ?? "", s)
    const found = results(entries, query)
    const view = s.view ?? "cards"
    const typeKeys = Record.keys(names)

    const card = (e: Entry) => {
      const type = typeName(names, e.types[0] ?? "")
      const sub = `${type} · level ${e.level}`
      if (!e.drawn) {
        return h.article.key(e.id).attrs({ class: "card planned", id: `card-${e.id}` }).children(
          h.h3(e.title),
          h.p.attrs({ class: "sub" }).children(`${sub} · Not drawn yet`),
          h.p(e.story),
          h.p.attrs({ class: "cite" }).children(
            e.url === undefined ? e.cite : h.a.attr("href", e.url).children(e.cite)
          ),
          e.needs === undefined ? null : h.p.attrs({ class: "needs" }).children(`Needs ${e.needs}`)
        )
      }
      const [w, ht] = e.size ?? [390, 260]
      const thumb = h.div.attrs({ class: "thumb" }).children(
        h.img.attrs({ src: `/e/${e.id}.svg`, alt: e.alt ?? "", loading: "lazy", width: `${w}`, height: `${ht}` })
      )
      return h.a.key(e.id).attrs({ class: view === "source" ? "card drawn spec" : "card drawn", href: `/e/${e.id}` })
        .children(
          view === "source" && e.head !== undefined ? h.pre.attrs({ class: "head" }).children(e.head) : thumb,
          h.div.attrs({ class: "meta" }).children(h.h3(e.title), h.p.attrs({ class: "sub" }).children(sub))
        )
    }

    const list = (items: ReadonlyArray<Entry>) =>
      h.table.attrs({ class: "list" }).children(
        h.thead(h.tr(h.th("Example"), h.th("Type"), h.th("From"), h.th("Level"), h.th("Drawn"))),
        h.tbody(
          ...Array.map(items, (e) =>
            h.tr.key(e.id).children(
              h.td(e.drawn ? h.a.attr("href", `/e/${e.id}`).children(e.title) : e.title),
              h.td(typeName(names, e.types[0] ?? "")),
              h.td(fromLabel[e.from] ?? e.from),
              h.td(globalThis.String(e.level)),
              h.td(e.drawn ? "Drawn" : "Not drawn yet")
            ))
        )
      )

    const grid = (items: ReadonlyArray<Entry>) =>
      view === "list" ? list(items) : h.div.attrs({ class: "grid" }).children(...Array.map(items, card))

    const shelves = () => {
      const drawn = Array.filter(entries, (e) => e.drawn)
      const own = Array.filter(drawn, (e) => e.from === "own")
      const outside = Array.filter(drawn, (e) => e.from !== "own")
      const planned = Array.filter(entries, (e) => !e.drawn)
      return [
        h.section.attrs({ class: "shelf", "aria-labelledby": "shelf-own" }).children(
          h.h2.attr("id", "shelf-own").children("The library, drawn from its own repository"),
          grid(own)
        ),
        h.section.attrs({ class: "shelf", "aria-labelledby": "shelf-out" }).children(
          h.h2.attr("id", "shelf-out").children("Drawn from specifications and public sources"),
          grid(outside)
        ),
        h.details.attrs({ class: "shelf planned-shelf" }).children(
          h.summary(h.h2(`${plural(planned.length, "example")} not drawn yet`)),
          grid(planned)
        )
      ]
    }

    const near = () => {
      const words = query.words
      const hints = Array.filter(
        typeKeys,
        (k) =>
          Array.some(words, (w) => String.startsWith(k, w) || String.includes(String.toLowerCase(names[k] ?? ""), w))
      )
      return h.section.attrs({ class: "empty" }).children(
        h.h2(`Nothing matches “${s.q ?? ""}”.`),
        hints.length === 0
          ? null
          : h.p(
            ...Array.flatMap(hints.slice(0, 5), (k, i) => [
              i === 0 ? "" : ", ",
              h.a.attr("href", `/gallery?type=${k}`).children(names[k] ?? k)
            ])
          ),
        h.button.attrs({ type: "button", class: "btn" }).on("click", GalleryMessage.ClearedSearch()).children(
          "Clear the search"
        )
      )
    }

    const facetSelect = (facet: Facet, label: string, values: ReadonlyArray<readonly [string, string]>) => {
      const n = counts(entries, query, facet)
      const picked = query.picked[facet] ?? ""
      return h.select.attrs({ "aria-label": label, class: picked === "" ? "facet" : "facet on" }).value(picked)
        .on("change", ({ value }) => GalleryMessage.PickedFacet({ facet, value }))
        .children(
          h.option.attr("value", "").children(label),
          ...Array.map(values, ([v, name]) => h.option.attr("value", v).children(`${name} (${n.get(v) ?? 0})`))
        )
    }

    const typeCounts = counts(entries, query, "type")
    const features = [...new Set(Array.flatMap(entries, (e) => e.features))].sort()
    const views: ReadonlyArray<readonly [string, string]> = [["cards", "Drawings"], ["source", "Text"], [
      "list",
      "List"
    ]]

    return h.div.attrs({ class: "gallery" }).children(
      h.nav.attrs({ class: "types", "aria-label": "Types" }).children(
        ...Array.map(typeKeys, (k) =>
          h.button.key(k).attrs({
            type: "button",
            class: (typeCounts.get(k) ?? 0) === 0 ? "chip zero" : "chip",
            "aria-pressed": `${query.picked.type === k}`
          }).on("click", GalleryMessage.PickedFacet({ facet: "type", value: k })).children(
            names[k] ?? k,
            h.span.attrs({ class: "n" }).children(globalThis.String(typeCounts.get(k) ?? 0))
          ))
      ),
      h.div.attrs({ class: "bar" }).children(
        h.input.attrs({
          type: "search",
          class: "search",
          "aria-label": "Search the examples",
          placeholder: "type:sequence from:spec level:1",
          autocomplete: "off",
          spellcheck: "false"
        }).value(s.q ?? "").on("input", ({ value }) => GalleryMessage.UpdatedSearch({ text: value })),
        facetSelect("from", "Any source", Record.toEntries(fromLabel)),
        facetSelect("feature", "Any feature", Array.map(features, (f) => [f, f] as const)),
        facetSelect("level", "Any level", [["1", "Level 1"], ["2", "Level 2"], ["3", "Level 3"]]),
        facetSelect("is", "Drawn or not", [["drawn", "Drawn"], ["planned", "Not drawn yet"]]),
        h.span.attrs({ class: "total", role: "status" }).children(`${found.length} of ${entries.length}`),
        h.div.attrs({ class: "views", role: "group", "aria-label": "View" }).children(
          ...Array.map(views, ([v, name]) =>
            h.button.key(v).attrs({ type: "button", "aria-pressed": `${view === v}` })
              .on("click", GalleryMessage.PickedView({ view: v })).children(name))
        )
      ),
      h.main.attrs({ class: "results", id: "results" }).children(
        ...(found.length === 0 ? [near()] : isFiltered(query) ? [grid(found)] : shelves())
      )
    )
  }
})

/** What the server passes: every entry and the type names; the route comes from the URL. */
export interface Props {
  readonly entries: ReadonlyArray<Entry>
  readonly names: Readonly<Record<string, string>>
}

/** The server render, at /gallery with no query (the prerender); the browser adopts it at whatever query its URL has. */
export const render = (key: string, props: Props) =>
  HtmlServer.renderToHtml(Gallery, { ...props, route: GalleryRoute.Index({ search: {} }) }, {
    budget: 0,
    key,
    includeProps: true,
    static: true
    // @effect-diagnostics-next-line strictEffectProvide:off -- the build's entry point renders each island once
  }).pipe(Effect.provide(Router.static({ routes: GalleryRoute, url: "/gallery" })))

/**
 * Hydrates the gallery from its server state at whatever query the URL has, calling `live` once it has adopted the
 * page. Its loader (islands/load.ts) runs it on first use, so the first load is the static gallery.
 */
export const start = (place: HTMLElement, state: unknown, live: () => void): void => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- the server wrote it with serializeState
  const s = state as Renderer.State
  const props = Effect.zipWith(
    HtmlHydrate.decodeProps(Gallery, s),
    Router.props(GalleryRoute),
    (p, { route }) => ({ ...p, route })
  )
  Effect.gen(function*() {
    const root = yield* HtmlHydrate.hydrateEffect(Gallery, props, place, s)
    yield* root.adopted
    live()
    return yield* Effect.never
  }).pipe(
    Effect.scoped,
    Effect.provide(BrowserRouter.layer({ routes: GalleryRoute, focus: false, scroll: false })),
    Effect.runFork
  )
}
