/**
 * The type pages, /t/<key>, from their page documents (typePage.ts): each draws its type's one-liner, the first
 * level-1 example in the catalog's order, in the room, whose island is the slider alone (its forms are the
 * one-liner's, drawn here): every type page shares its code.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { HtmlServer } from "effect/ui/html"
import * as Character from "../character/pages.ts"
import { drawBlocks } from "../draw.ts"
import * as Room from "../islands/Room.ts"
import { pageMd } from "../markdown.ts"
import { typePage } from "../typePage.ts"
import { type Key, keys } from "../types.ts"
import { DocumentPage, room, type Site } from "../views.ts"
import type { Catalog } from "./catalog.ts"
import type { Built } from "./examples.ts"
import { Entries, type Island, morphEntry, roomEntry } from "./islands.ts"
import { emit, once } from "./pages.ts"
import { BuildError, toJson, writeNamed } from "./site.ts"

const roomProps = { width: 640, label: "Width" }

/**
 * A type page's forms for the room's morph (islands/RoomMorph.ts), which fetches them when the room first moves: the
 * one-liner's scenes as drawn here, in the order of their widths, without their description (the page holds it, and
 * the morph's frames are hidden from assistive technology), in a file named by its content. Its URL. A one-liner
 * with one form gets none: it never changes form, so nothing would play.
 */
export const formsFile = Effect.fn("docs/build/typePages/formsFile")(function*(key: string, drawn: Built["forms"]) {
  const forms = Array.map(
    Array.sortWith(drawn, (f) => f.from, Number.Order),
    (f) => ({ from: f.from, scene: { ...f.scene, description: "" } })
  )
  return yield* writeNamed(`forms-${key}`, yield* toJson(forms))
})

/** A type's one-liner: its first level-1 example in the catalog's order, which is the author's. */
const oneLinerOf = (catalog: Catalog, key: Key): Option.Option<Built> =>
  Array.head(
    Array.sortWith(
      Array.filter(catalog.built, (b) => b.key === key && b.example.level === 1),
      catalog.place,
      Number.Order
    )
  )

const typePageOf = Effect.fnUntraced(function*(site: Site, catalog: Catalog, roomName: string, key: Key) {
  const found = oneLinerOf(catalog, key)
  if (Option.isNone(found)) {
    return yield* new BuildError({ message: `the ${key} type has no level-1 example to draw on its page` })
  }
  const oneLiner = found.value
  const doc = typePage({
    key,
    example: oneLiner.example,
    examples: Array.filter(catalog.entries, (e) => e.types.includes(key))
  })
  const drawings = drawBlocks(doc, {})
  const props = { ...roomProps, ...(oneLiner.forms.length > 1 ? { forms: yield* formsFile(key, oneLiner.forms) } : {}) }
  const islands: ReadonlyArray<Island> = [{ key: "room", rendered: yield* Room.render("room", props), deferred: true }]
  yield* emit(
    { path: `/t/${key}`, file: `t/${key}.html`, entries: [roomName], mdText: pageMd(doc) },
    HtmlServer.renderToHtml(
      DocumentPage(site, doc, drawings, new Map([["at-1440", (h) => room(h, oneLiner.forms)]])),
      {},
      once
    ),
    islands,
    Character.typeFacts(key, doc)
  )
  return doc
})

/** Every type's page, in the types' order: their page documents. */
export const typePages = Effect.fn("docs/build/typePages/typePages")(function*(site: Site, catalog: Catalog) {
  const entries = yield* Entries
  const roomName = yield* entries.add(roomEntry)
  yield* entries.add(morphEntry)
  return yield* Effect.forEach(keys, (key) => typePageOf(site, catalog, roomName, key), { concurrency: 1 })
})
