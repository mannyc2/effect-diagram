/**
 * The pages, as Effect UI components rendered once on the server (`HtmlServer.renderToHtml`) and never hydrated:
 * the shell, the gallery's front, an example's sheet, a page document (guides and type pages) and the playground's
 * frame. Drawings ship as SVG with no script (`Responsive`: every form under container queries, so a drawing
 * re-forms at 390 px instead of shrinking). Each interactive part is an island: the page leaves its place
 * (`data-island`), and the build renders and splices the island's own root there, which the browser hydrates.
 */
import type * as Problem from "effect-diagram/Problem"
import type * as Scene from "effect-diagram/Scene"
import { DiagramView, Responsive } from "effect-diagram/ui"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { Head } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlHead, Markdown, MarkdownParser } from "effect/ui/html"
import { type Drawing, matchDrawing } from "./draw.ts"
import { custom, dataHead, ownTypeHref, ownTypeName } from "./Example.ts"
import type { Example } from "./Example.ts"
import { guidePath } from "./guidesPage.ts"
import { fromLabel } from "./islands/Gallery.ts"
import { box as roomBox } from "./islands/Room.ts"
import { Block, type Page } from "./Page.ts"
import type { Key } from "./types.ts"

/** Facts about the build every page states in its footer. */
export interface Site {
  readonly version: string
  readonly effect: string
  readonly commit: string
  readonly day: string
  /** Each type's display name by key. */
  readonly names: Readonly<Record<Key, string>>
}

type H = Html.H<never>

/** The width of a sheet's drawing column on a wide screen, passed to a board so it ships that column's form. */
export const sheetColumn = 960

/** An island's place: the build renders the island's own root inside it. */
export const island = (h: H, name: string, key: string): View.Content<never> =>
  h.div.attrs({ "data-island": name, id: key, class: `island island-${String.toLowerCase(name)}` })

/**
 * A type page's room: the width slider is an island (islands/Room.ts), and the box it sizes holds every form of the
 * drawing, drawn at build time and switched by container queries as the box narrows.
 */
export const room = (h: H, forms: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>) =>
  h.div.attrs({ class: "room" }).children(
    island(h, "Room", "room"),
    h.div.attrs({ class: "room-frame" }).children(
      h.div.attrs({ class: "room-box", id: roomBox }).children(Responsive(h, forms, { scheme: "auto" }))
    )
  )

const prose = (h: H, text: string) => Markdown.view(h, MarkdownParser.parseMarkdownLenient(text).document)

export const drawing = (
  h: H,
  d: Drawing,
  label: string,
  scheme: "light" | "dark" | "auto" = "auto"
): View.Content<never> =>
  matchDrawing(d, {
    forms: (f) => Responsive(h, f.forms, { label, scheme }),
    at: (a) =>
      h.div.attrs({ class: "fixed", style: `width:${a.width}px` }).children(
        DiagramView(h, a.scene, { label, scheme })
      )
  })

const shell = (h: H, site: Site, ...main: ReadonlyArray<View.Content<never>>) =>
  h.div.attrs({ class: "site" }).children(
    h.header.attrs({ class: "top" }).children(
      h.a.attrs({ href: "/", class: "brand" }).children("effect-diagram"),
      h.nav.attrs({ "aria-label": "Site" }).children(
        h.a.attr("href", "/examples").children("Examples"),
        h.a.attr("href", "/guides").children("Guides"),
        h.a.attr("href", "/play").children("Playground")
      )
    ),
    ...main,
    h.footer.attrs({ class: "foot" }).children(
      h.nav.attrs({ "aria-label": "Types", class: "type-links" }).children(
        ...Array.map(Record.toEntries(site.names), ([k, name]) => h.a.key(k).attr("href", `/t/${k}`).children(name))
      ),
      h.p(
        `effect-diagram ${site.version} · rewrite ${site.commit} · Effect ${site.effect}. `,
        `Every figure on these pages was read from the library's repository on ${site.day}.`
      )
    )
  )

/** A page that renders once on the server: no Model, no messages. */
const page = (name: string, title: string, description: string, view: (h: H) => View.Content<never>) =>
  Html.component({ name, model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    head: () => [
      Head.title(title),
      HtmlHead.lang("en"),
      HtmlHead.meta({ name: "description", content: description })
    ],
    view
  })

// THE GALLERY ------------------------------------------------------------------------------------------------------

export interface Facts {
  readonly drawn: number
  readonly planned: number
  readonly codes: number
  readonly formats: number
}

export const GalleryPage = (site: Site, facts: Facts) =>
  page(
    "GalleryPage",
    "effect-diagram: thirty-three kinds of diagram, drawn from text",
    `${facts.drawn} drawn examples and ${facts.planned} planned, across the 33 diagram types effect-diagram reads and draws.`,
    (h) =>
      shell(
        h,
        site,
        h.section.attrs({ class: "lede", id: "lede" }).children(
          h.div(
            h.h1("Thirty-three kinds of diagram, ", h.em("drawn from text.")),
            h.p(
              "effect-diagram reads Mermaid and data files into Effect Schema models and draws them as SVG that ",
              "re-forms to its width. The drawings first in line are made from the library's own repository: its ",
              "modules, its budgets, its gates."
            )
          ),
          h.dl.attrs({ class: "facts", id: "facts" }).children(
            ...Array.map([
              [globalThis.String(33), "types, each with a Mermaid reader"],
              [globalThis.String(facts.drawn), "examples drawn, each a test"],
              [globalThis.String(facts.codes), "problem codes of its own, each with a summary"],
              [globalThis.String(facts.formats), "text formats it reads"]
            ], ([n, what]) => h.div.key(what!).children(h.dt.attrs({ class: "num" }).children(n!), h.dd(what!)))
          )
        ),
        island(h, "Gallery", "gallery")
      )
  )

// AN EXAMPLE'S SHEET -----------------------------------------------------------------------------------------------

export interface SheetInput {
  readonly example: Example
  readonly key: Key | typeof custom
  readonly drawing: Drawing
  /** The example's `also` drawings, each with its caption, in one scheme when it names one. */
  readonly also?: ReadonlyArray<
    { readonly caption: string; readonly drawing: Drawing; readonly scheme?: "light" | "dark" }
  >
  /** What reading the text and checking its model found, each with its path and fix. */
  readonly found: ReadonlyArray<Problem.Problem>
  /** What drawing found at each snapshot width. */
  readonly fit: ReadonlyArray<{ readonly width: number; readonly problems: ReadonlyArray<Problem.Problem> }>
  readonly prev: Example | undefined
  readonly next: Example | undefined
  /** The guide it links to: the one that shows it, else the first. */
  readonly guide: { readonly id: string; readonly title: string }
  /** A live board in place of the drawing (an example with `drag`). */
  readonly board: boolean
  /** An island under the drawing (an example's `island`), by its name. */
  readonly island?: string | undefined
}

const formatName: Readonly<Record<Example["format"], string>> = {
  mermaid: "Mermaid",
  yaml: "YAML",
  json: "JSON",
  lines: "The line form"
}

/** The file an example's text is offered as, by its format. */
export const extension: Readonly<Record<Example["format"], string>> = {
  mermaid: "mmd",
  yaml: "yaml",
  json: "json",
  lines: "txt"
}

/** The playground's address with a text loaded. */
export const playHref = (format: string, text: string, type?: string): string =>
  `/play?format=${format}${type === undefined ? "" : `&type=${type}`}&text=${encodeURIComponent(text)}`

const problemRows = (h: H, input: SheetInput) => {
  const all = [
    ...Array.map(input.found, (p) => ({ when: "Reading", p })),
    ...Array.flatMap(input.fit, (r) => Array.map(r.problems, (p) => ({ when: `At ${r.width} px`, p })))
  ]
  return all.length === 0
    ? h.p("Read, checked and drawn at 390 and 1440 px with no problems.")
    : h.table.attrs({ class: "problems" }).children(
      h.thead(h.tr(h.th("When"), h.th("Code"), h.th("Where"), h.th("What"))),
      h.tbody(
        ...Array.map(all, ({ p, when }, i) =>
          h.tr.key(`${i}`).children(
            h.td(when),
            h.td(h.code(p.code)),
            h.td(h.code(p.at === "" ? "/" : p.at)),
            h.td(p.message)
          ))
      )
    )
}

/** An example's data: its first lines, and the whole file to download. */
const dataSection = (h: H, files: NonNullable<Example["data"]>) =>
  h.section.attrs({ class: "data", "aria-labelledby": "data-h" }).children(
    h.h2.attr("id", "data-h").children("Its data"),
    ...Array.flatMap(files, (data) => {
      const { head, more } = dataHead(data.text)
      return [
        h.p(h.code(`examples/data/${data.file}`), more === 0 ? "" : `, its first lines (${more} more in the file)`),
        h.pre.attrs({ class: "code" }).children(h.code(head)),
        h.div.attrs({ class: "actions" }).children(
          h.a.attrs({ class: "btn", href: `/data/${data.file}`, download: data.file }).children(`Download ${data.file}`)
        )
      ]
    })
  )

/** Where an example comes from, as its sheet says it in a sentence: the kind's label, else the kind itself. */
const fromWords = (from: string): string =>
  Option.match(Option.fromUndefinedOr(fromLabel[from]), { onNone: () => from, onSome: String.toLowerCase })

export const SheetPage = (site: Site, input: SheetInput) => {
  const { example: e, key } = input
  const name = key === custom ? ownTypeName : site.names[key]
  const typeHref = key === custom ? ownTypeHref : `/t/${key}`
  const src = e.source
  return page(
    "SheetPage",
    `${e.title} · effect-diagram`,
    e.story,
    (h) =>
      shell(
        h,
        site,
        h.main.attrs({ class: "sheet" }).children(
          h.p.attrs({ class: "back" }).children(h.a.attr("href", "/examples").children("All examples")),
          h.h1(e.title),
          h.p.attrs({ class: "story" }).children(e.story),
          h.p.attrs({ class: "sub" }).children(
            h.a.attr("href", typeHref).children(name),
            ` · level ${e.level} · ${Array.join(e.features, ", ")}`
          ),
          h.figure.attrs({ class: "drawing", id: "drawing" }).children(
            input.board ? island(h, "Board", "board") : drawing(h, input.drawing, e.title)
          ),
          input.island === undefined ? null : island(h, input.island, String.toLowerCase(input.island)),
          ...Array.map(input.also ?? [], (a, i) =>
            h.figure.attrs({ class: "drawing", id: `also-${i + 1}` }).children(
              drawing(h, a.drawing, a.caption, a.scheme),
              h.figcaption(a.caption)
            )),
          h.section.attrs({ class: "source", "aria-labelledby": "source-h" }).children(
            h.h2.attr("id", "source-h").children(formatName[e.format]),
            h.pre.attrs({ class: "code whole", id: "source" }).children(h.code(e.text)),
            h.div.attrs({ class: "actions" }).children(
              h.a.attrs({
                class: "btn",
                href: `/e/${e.id}.${extension[e.format]}`,
                download: `${e.id}.${extension[e.format]}`
              })
                .children("Download"),
              // The playground draws the 33 types; an example's own type is drawn only here.
              key === custom ? null : h.a.attrs({
                class: "btn",
                href: playHref(e.format, e.text, e.format === "mermaid" ? undefined : key)
              }).children("Open in the playground")
            )
          ),
          e.code === undefined ? null : h.section.attrs({ class: "code-used", "aria-labelledby": "code-h" }).children(
            h.h2.attr("id", "code-h").children("The code"),
            h.p(h.code(`examples/code/${e.code.file}`)),
            h.pre.attrs({ class: "code" }).children(h.code(e.code.text))
          ),
          e.data === undefined ? null : dataSection(h, e.data),
          h.section.attrs({ class: "cite", "aria-labelledby": "cite-h" }).children(
            h.h2.attr("id", "cite-h").children("Where it comes from"),
            h.p(
              src.url === undefined ? src.cite : h.a.attr("href", src.url).children(src.cite),
              ` (${fromWords(src.from)})`
            ),
            src.command === undefined ? null : h.pre.attrs({ class: "code" }).children(h.code(src.command)),
            src.at === undefined ? null : h.p(`Read at ${src.at}.`),
            src.licence === undefined ? null : h.p(`Licence: ${src.licence}.`)
          ),
          h.section.attrs({ class: "found", "aria-labelledby": "found-h" }).children(
            h.h2.attr("id", "found-h").children("What the library found"),
            problemRows(h, input)
          ),
          h.nav.attrs({ class: "next", "aria-label": "More examples" }).children(
            input.prev === undefined ? null : h.a.attr("href", `/e/${input.prev.id}`).children(`← ${input.prev.title}`),
            h.a.attr("href", guidePath(input.guide.id)).children(input.guide.title),
            key === custom ? null : h.a.attr("href", `/t/${key}`).children(`Every ${name} example`),
            input.next === undefined ? null : h.a.attr("href", `/e/${input.next.id}`).children(`${input.next.title} →`)
          )
        )
      )
  )
}

// A PAGE DOCUMENT --------------------------------------------------------------------------------------------------

/**
 * A guide or a type page from its document: each block by its id, so the character can anchor on it. `after` puts
 * what is not a block (a type page's room) after the block of that id.
 */
export const DocumentPage = (
  site: Site,
  doc: Page,
  drawings: ReadonlyMap<string, Drawing>,
  after: ReadonlyMap<string, (h: H) => View.Content<never>> = new Map()
) =>
  page("DocumentPage", `${doc.title} · effect-diagram`, doc.lede, (h) =>
    shell(
      h,
      site,
      h.main.attrs({ class: "doc", id: doc.id }).children(
        h.h1(doc.title),
        h.p.attrs({ class: "story" }).children(doc.lede),
        ...Array.flatMap(doc.blocks, (b) => [block(h, doc, drawings, b), after.get(b.id)?.(h) ?? null])
      )
    ))

const block = (
  h: H,
  doc: Page,
  drawings: ReadonlyMap<string, Drawing>,
  b: Page["blocks"][number]
): View.Content<never> =>
  Block.match(b, {
    heading: (x): View.Content<never> => (x.level === 2 ? h.h2 : h.h3).key(x.id).attrs({ id: x.id }).children(x.text),
    text: (x): View.Content<never> => h.div.key(x.id).attrs({ id: x.id, class: "text" }).children(prose(h, x.text)),
    note: (x): View.Content<never> => h.aside.key(x.id).attrs({ id: x.id, class: "note" }).children(prose(h, x.text)),
    code: (x): View.Content<never> =>
      h.pre.key(x.id).attrs({ id: x.id, class: `code lang-${x.lang}` }).children(h.code(x.code)),
    diagram: (x): View.Content<never> => {
      const d = drawings.get(x.id)
      return h.figure.key(x.id).attrs({ id: x.id, class: "drawing" }).children(
        d === undefined ? null : drawing(h, d, x.caption ?? doc.title),
        x.caption === undefined ? null : h.figcaption(x.caption)
      )
    },
    example: (x): View.Content<never> => {
      const d = drawings.get(x.id)
      return h.div.key(x.id).attrs({ id: x.id, class: "example" }).children(
        h.pre.attrs({ class: `code lang-${x.lang}` }).children(h.code(x.code)),
        h.figure.attrs({ class: "drawing" }).children(d === undefined ? null : drawing(h, d, doc.title)),
        x.ref === undefined ? null : h.p(h.a.attr("href", `/e/${x.ref}`).children("Its sheet"))
      )
    },
    blank: (x): View.Content<never> => h.div.key(x.id).attrs({ id: x.id, class: "blank" }).children(h.p(x.prompt)),
    shows: (x): View.Content<never> => {
      const d = drawings.get(x.id)
      return h.figure.key(x.id).attrs({ id: x.id, class: "drawing" }).children(
        d === undefined ? null : drawing(h, d, doc.title)
      )
    }
  })

/** One block of a page document alone, as its page renders it: the markup a character's edit puts in (step 14). */
export const BlockView = (doc: Page, drawings: ReadonlyMap<string, Drawing>, b: Page["blocks"][number]) =>
  page("BlockView", doc.title, doc.lede, (h) => block(h, doc, drawings, b))

// THE PLAYGROUND ---------------------------------------------------------------------------------------------------

export const PlayPage = (site: Site) =>
  page(
    "PlayPage",
    "Playground · effect-diagram",
    "Mermaid, the line form or JSON in; the drawing and its problems out, as you type.",
    (h) =>
      shell(
        h,
        site,
        h.main.attrs({ class: "play-page" }).children(h.h1("Playground"), island(h, "Play", "play"))
      )
  )
