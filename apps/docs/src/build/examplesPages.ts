/**
 * The examples' pages, on the design system's stylesheet: /examples, every area's (areas.ts) examples by type, and a
 * page for each area, its featured example drawn large and its types' examples on cards. They show the catalog's
 * examples of a type, each group named for its type (or for types of their own); the rest show a feature (a look, a
 * drag, a format) on a drawing another example has, and keep their sheets. Within a type, the cards go by level,
 * then in the catalog's order, which is the author's. Every example of a type is in an area, and every area's
 * featured example is one of its own.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { HtmlServer } from "effect/ui/html"
import { allPath, type Area, areaPath, areas, type TypeKey } from "../areas.ts"
import { altOf, at, firstSentence } from "../draw.ts"
import { custom, ownTypeHref } from "../Example.ts"
import {
  AllPage,
  type AreaContent,
  areaMd,
  AreaPage,
  type Card,
  examplesMd,
  type Forms,
  plateWidest,
  plateWidths,
  playHref,
  type TypeHead
} from "../examplesPage.ts"
import { codecs, names } from "../types.ts"
import type { Site } from "../views.ts"
import type { Catalog } from "./catalog.ts"
import type { Built } from "./examples.ts"
import { Entries, masonryEntry, roomWidthEntry } from "./islands.ts"
import { emit, once, uiSheet } from "./pages.ts"
import { BuildError, builtFrom } from "./site.ts"

const typeGroups: ReadonlySet<string> = new Set(Array.append(Record.values(names), "Custom types"))

/** The catalog's examples of a type (or of types of their own): by level, then in the catalog's order, then title. */
export const ofTypesOf = (catalog: Catalog): ReadonlyArray<Built> =>
  Array.sort(
    Array.filter(catalog.built, (b) => typeGroups.has(catalog.groupOf.get(b.example.id) ?? "")),
    Order.combine(
      Order.combine(
        Order.mapInput(Number.Order, (b: Built) => b.example.level),
        Order.mapInput(Number.Order, catalog.place)
      ),
      (a: Built, b: Built) => String.localeCompare(a.example.title, b.example.title)
    )
  )

/** An example on a card: an image of its drawing (/e/<id>.svg), which opens it in the playground. */
export const cardOf = (b: Built): Card => {
  const e = b.example
  const scene = b.at[0]!.drawn.scene
  return {
    id: e.id,
    title: e.title,
    story: e.story,
    type: b.key,
    href: playHref(e.id, e.format, b.key),
    src: `/e/${e.id}.svg`,
    width: Math.round(scene.width),
    height: Math.round(scene.height),
    alt: altOf(b.prepared)
  }
}

const headOfType = (key: TypeKey): TypeHead =>
  key === custom
    ? {
      key,
      name: "Custom types",
      use: "Diagrams none of the 33 types draws, each a type of its own made with the library's API: a Schema for " +
        "its model, and a drawing.",
      href: ownTypeHref
    }
    : {
      key,
      name: names[key],
      use: firstSentence(codecs[key].diagram.guide.use),
      href: `/t/${key}`
    }

/**
 * A featured drawing's forms: the library's, as far as the plate is wide, and the drawing at each of the plate's
 * widths (examplesPage.ts) where that is a quarter wider than the library's form there, as a chart drawn wide is.
 */
export const featuredForms = (b: Built): Forms => {
  const own = Array.filter(b.forms, (f) => f.from <= plateWidest)
  const shownAt = (width: number) =>
    Option.getOrElse(Array.last(Array.filter(own, (f) => f.from <= width)), () => own[0]!)
  const wider = Array.filter(
    Array.map(plateWidths, (width) => ({ from: width, scene: at(b.prepared, width).scene })),
    (f) => f.scene.width > shownAt(f.from).scene.width * 1.25
  )
  return Array.sortWith(Array.appendAll(own, wider), (f) => f.from, Number.Order)
}

const contentOf = Effect.fnUntraced(function*(ofTypes: ReadonlyArray<Built>, area: Area) {
  const found = Array.findFirst(ofTypes, (b) => b.example.id === area.featured)
  if (Option.isNone(found) || !area.types.includes(found.value.key)) {
    return yield* new BuildError({
      message: `the ${area.slug} area features ${area.featured}, which is none of its examples`
    })
  }
  const content: AreaContent = {
    area,
    featured: { card: cardOf(found.value), forms: featuredForms(found.value) },
    types: Array.map(area.types, (key) => ({
      head: headOfType(key),
      cards: Array.map(Array.filter(ofTypes, (b) => b.key === key), cardOf)
    }))
  }
  return content
})

/** /examples and each area's page: the catalog's examples of a type, which the homepage draws from (home.ts). */
export const examplesPages = Effect.fn("docs/build/examplesPages/examplesPages")(
  function*(site: Site, catalog: Catalog) {
    const entries = yield* Entries
    const masonry = yield* entries.add(masonryEntry)
    yield* entries.add(roomWidthEntry)
    const ofTypes = ofTypesOf(catalog)
    const contents = yield* Effect.forEach(areas, (area) => contentOf(ofTypes, area), { concurrency: 1 })
    const inAreas: ReadonlySet<string> = new Set(
      Array.flatMap(contents, (c) => Array.flatMap(c.types, (t) => Array.map(t.cards, (card) => card.id)))
    )
    const outside = Array.map(Array.filter(ofTypes, (b) => !inAreas.has(b.example.id)), (b) => b.example.id)
    if (outside.length > 0) {
      return yield* new BuildError({ message: `examples in no area: ${Array.join(outside, ", ")}` })
    }
    const from = builtFrom(site)
    yield* emit(
      {
        path: allPath,
        file: `${String.slice(allPath, 1)}.html`,
        entries: [masonry],
        stylesheet: uiSheet,
        mdText: examplesMd(contents)
      },
      HtmlServer.renderToHtml(AllPage(from, contents), {}, once),
      []
    )
    for (const content of contents) {
      const path = areaPath(content.area)
      yield* emit(
        {
          path,
          file: `${String.slice(path, 1)}.html`,
          entries: [masonry],
          stylesheet: uiSheet,
          mdText: areaMd(content)
        },
        HtmlServer.renderToHtml(AreaPage(from, content), {}, once),
        []
      )
    }
    return ofTypes
  }
)
