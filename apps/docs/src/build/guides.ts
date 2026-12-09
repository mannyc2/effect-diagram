/**
 * The guides (guides/index.ts), on the design system's stylesheet: /guides, every guide on a card under its group,
 * and a page for each. A guide shows the catalog's examples of a feature by id, each drawn as its sheet draws it,
 * with the drawings it adds; a sheet links the guide that shows its example, else the first. No example is shown
 * twice, by one guide or by two. Every example of a feature is in a guide but those that show what only their sheet
 * has (`sheetsOnly`: the character, the live timing). A guide that shows what is no example, or an example of a
 * feature that is in no guide, stops the build.
 */
import type * as Diagram from "effect-diagram/Diagram"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { HtmlServer } from "effect/ui/html"
import { type Guide, guides, sheetsOnly } from "../../guides/index.ts"
import * as Character from "../character/pages.ts"
import { altOf, drawBlocks, type Drawing, prepare } from "../draw.ts"
import { custom, type Example } from "../Example.ts"
import { playHref } from "../examplesPage.ts"
import { read } from "../files.ts"
import {
  GuideBlockView,
  GuidePage,
  guidePath,
  guidesMd,
  GuidesPage,
  guidesPath,
  type Listed,
  type Shown
} from "../guidesPage.ts"
import { pageMd } from "../markdown.ts"
import type * as Page from "../Page.ts"
import { isKey, type Key } from "../types.ts"
import { extension, type Site } from "../views.ts"
import type { Catalog } from "./catalog.ts"
import { type Built, drawingOf } from "./examples.ts"
import { uiEntries } from "./islands.ts"
import { emit, once, uiSheet } from "./pages.ts"
import { BuildError, builtFrom } from "./site.ts"

/** A guide's page document, with the types it makes itself. */
export interface GuideDoc {
  readonly guide: Guide
  readonly doc: Page.Page
  readonly own: Readonly<Record<string, Diagram.Any>>
}

/** The guides and the examples they show. */
export interface Guides {
  /** Each guide's page document, in the order the guides' pages list them. */
  readonly docs: ReadonlyArray<GuideDoc>
  /** Each example a guide shows, with the guide and the block that show it. */
  readonly showing: ReadonlyMap<string, { readonly doc: Page.Page; readonly block: string }>
}

/** Each guide's page document, and the examples the guides show: an example shown twice stops the build. */
export const showings: Effect.Effect<Guides, BuildError> = /*#__PURE__*/ Effect.gen(function*() {
  const docs = Array.map(guides, (g) => ({ guide: g, doc: g.page(read), own: g.types ?? {} }))
  const showing = new Map<string, { readonly doc: Page.Page; readonly block: string }>()
  for (const { doc } of docs) {
    for (const b of doc.blocks) {
      if (b._tag !== "shows") continue
      const other = showing.get(b.example)
      if (other !== undefined) {
        return yield* new BuildError({
          message: `${b.example} is shown twice: by ${other.doc.id}#${other.block} and ${doc.id}#${b.id}`
        })
      }
      showing.set(b.example, { doc, block: b.id })
    }
  }
  return { docs, showing }
})

/** The guide that shows an example, else the first. */
export const guideOf = (guides: Guides, e: Example): { readonly id: string; readonly title: string } => {
  const doc = guides.showing.get(e.id)?.doc ?? guides.docs[0]!.doc
  return { id: doc.id, title: doc.title }
}

/** Every example of a feature is in a guide, and `sheetsOnly` names only examples of a feature no guide shows. */
const everyFeatureShown = Effect.fnUntraced(
  function*(guides: Guides, catalog: Catalog, ofTypeIds: ReadonlySet<string>) {
    const unshown = Array.filter(
      catalog.built,
      (b) => !ofTypeIds.has(b.example.id) && !guides.showing.has(b.example.id) && !sheetsOnly.includes(b.example.id)
    )
    if (unshown.length > 0) {
      return yield* new BuildError({
        message: `examples of a feature in no guide: ${Array.join(Array.map(unshown, (b) => b.example.id), ", ")}`
      })
    }
    const strayOnly = Array.filter(
      sheetsOnly,
      (id) => !catalog.byId.has(id) || ofTypeIds.has(id) || guides.showing.has(id)
    )
    if (strayOnly.length > 0) {
      return yield* new BuildError({
        message: `sheetsOnly names what is no example of a feature, or one a guide shows: ${
          Array.join(strayOnly, ", ")
        }`
      })
    }
  }
)

/** Each example a guide shows, by id, drawn as its sheet draws it, with the drawings it adds (sheets.ts). */
const shownOf = Effect.fnUntraced(
  function*(guides: Guides, catalog: Catalog, alsoById: ReadonlyMap<string, Shown["also"]>) {
    const shown = new Map<string, Shown>()
    for (const [id, { block, doc }] of guides.showing) {
      const b = catalog.byId.get(id)
      if (b === undefined) {
        return yield* new BuildError({ message: `guide ${doc.id}: block ${block} shows ${id}, which is no example` })
      }
      const e = b.example
      shown.set(id, {
        example: e,
        drawing: drawingOf(b),
        alt: altOf(b.prepared),
        also: alsoById.get(id) ?? [],
        href: playHref(e.id, e.format, b.key),
        file: `${e.id}.${extension[e.format]}`
      })
    }
    return shown
  }
)

const keyOf = (type: string | undefined): Key | undefined => (type !== undefined && isKey(type) ? type : undefined)

/** The types a guide draws, in its order, for its card: each example's first type, then each diagram's. */
const typesOf = (
  doc: Page.Page,
  own: Readonly<Record<string, Diagram.Any>>,
  byId: ReadonlyMap<string, Built>
): ReadonlyArray<Key | typeof custom> => {
  const out: Array<Key | typeof custom> = []
  for (const b of doc.blocks) {
    const type = b._tag === "shows"
      ? byId.get(b.example)?.key
      : b._tag !== "diagram" && b._tag !== "example"
      ? undefined
      : b.diagram.type !== undefined && own[b.diagram.type] !== undefined
      ? custom
      : prepare(b.diagram.format, b.diagram.text, keyOf(b.diagram.type)).diagram.name
    if (type !== undefined && (type === custom || isKey(type)) && !out.includes(type)) out.push(type)
  }
  return out
}

/** /guides, and each guide's page. */
export const guidePages = Effect.fn("docs/build/guides/guidePages")(function*(
  site: Site,
  guides: Guides,
  catalog: Catalog,
  ofTypes: ReadonlyArray<Built>,
  alsoById: ReadonlyMap<string, Shown["also"]>
) {
  yield* everyFeatureShown(guides, catalog, new Set(Array.map(ofTypes, (b) => b.example.id)))
  const shownById = yield* shownOf(guides, catalog, alsoById)
  const shown = (id: string): Shown | undefined => shownById.get(id)
  const shownDrawing = (id: string): Drawing | undefined => shownById.get(id)?.drawing
  const listed: ReadonlyArray<Listed> = Array.map(guides.docs, ({ doc, guide, own }) => ({
    doc,
    group: guide.group,
    types: typesOf(doc, own, catalog.byId)
  }))
  const from = builtFrom(site)
  const index = yield* HtmlServer.renderToHtml(GuidesPage(from, listed), {}, once)
  yield* emit(
    {
      path: guidesPath,
      file: `${String.slice(guidesPath, 1)}.html`,
      entries: uiEntries(index.html),
      stylesheet: uiSheet,
      mdText: guidesMd(listed)
    },
    Effect.succeed(index),
    []
  )
  for (const { doc, own } of guides.docs) {
    const path = guidePath(doc.id)
    const drawn = { drawings: drawBlocks(doc, own, shownDrawing), shown }
    const page = yield* HtmlServer.renderToHtml(GuidePage(from, listed, doc, drawn), {}, once)
    yield* emit(
      {
        path,
        file: `${String.slice(path, 1)}.html`,
        entries: uiEntries(page.html),
        stylesheet: uiSheet,
        mdText: pageMd(doc, (id) => catalog.byId.get(id)?.example)
      },
      Effect.succeed(page),
      [],
      Character.guideFacts(doc, own, shownDrawing, GuideBlockView(shown))
    )
  }
})
