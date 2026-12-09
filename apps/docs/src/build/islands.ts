/**
 * The islands and their entries. Only islands hydrate (the gallery's search, the playground, a type page's room, a
 * board): each renders as its own keyed root, spliced into the place its page left, with its state in a script beside
 * it or, for an island that starts on first use, in a file the place names. Each island's entry is a module the build
 * generates for Bun to bundle (bundles.ts), in a group of its own unless it shares one.
 */
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { HtmlServer } from "effect/ui/html"
import { exportOf } from "../islands/exports.ts"
import * as Gallery from "../islands/Gallery.ts"
import * as Play from "../islands/Play.ts"
import * as Room from "../islands/Room.ts"
import { type Key, keys } from "../types.ts"
import { BuildError, Json, writeNamed } from "./site.ts"

export interface Island {
  readonly key: string
  readonly rendered: HtmlServer.Rendered<unknown>
  /** A script of its own beside the state (a board's props). */
  readonly props?: string
  /**
   * It starts on first use (islands/load.ts): its state is a file of its own, which the place names in
   * `data-state` and the island fetches when it starts, so the page's first load carries none of it.
   */
  readonly deferred?: boolean
}

/** A place a page leaves for an island: an empty element that names the island, its id the island's key. */
const place = /<div ([^>]*\bdata-island="[A-Za-z]+"[^>]*)><\/div>/g
const idOf = /\bid="([^"]+)"/

/**
 * Fills each island's place with its rendered root; every place must be filled, and every island placed. The place
 * of an island that starts on first use names its state's file.
 */
export const splice = Effect.fnUntraced(function*(html: string, islands: ReadonlyArray<Island>) {
  const byKey = new Map(Array.map(islands, (i) => [i.key, i] as const))
  const used = new Set<string>()
  const fill = Effect.fnUntraced(function*(attrs: string) {
    const id = Option.match(String.match(attrs, idOf), { onNone: () => "", onSome: (m) => m[1] ?? "" })
    const i = byKey.get(id)
    if (i === undefined) return yield* new BuildError({ message: `no island rendered for the place ${id}` })
    used.add(id)
    const state = i.deferred === true
      ? ` data-state="${yield* writeNamed(i.key, HtmlServer.serializeState(i.rendered.state))}"`
      : ""
    return `<div ${attrs}${state}>${i.rendered.html}</div>`
  })
  // Split at the places, whose attributes the pattern's group keeps: the text before the first place, then each
  // place's attributes and the text after it.
  const parts = yield* Effect.forEach(
    String.split(html, place),
    (part, n) => (n % 2 === 0 ? Effect.succeed(part) : fill(part)),
    { concurrency: 1 }
  )
  const unplaced = Array.findFirst(islands, (i) => !used.has(i.key))
  if (Option.isSome(unplaced)) {
    return yield* new BuildError({ message: `the island ${unplaced.value.key} has no place` })
  }
  return Array.join(parts, "")
})

// THE ENTRIES ------------------------------------------------------------------------------------------------------

/** A module the build generates for Bun to bundle, by its name, which a page's route lists. */
export interface Entry {
  readonly name: string
  readonly body: string
  /** The group it is bundled with (bundles.ts): its own name unless it shares one. */
  readonly group: string
}

/** The entries the pages have named so far. */
export class Entries extends /*#__PURE__*/ Context.Service<Entries, {
  /** Adds an entry, which keeps the place it was first added at: its name. */
  readonly add: (entry: Entry) => Effect.Effect<string>
  /** Every entry, in the order first added. */
  readonly all: Effect.Effect<ReadonlyArray<Entry>>
}>()("docs/build/islands/Entries") {}

/** No entry yet. */
export const layer: Layer.Layer<Entries> = /*#__PURE__*/ Layer.sync(Entries, () => {
  const byName = new Map<string, Entry>()
  return Entries.of({
    add: (entry) =>
      Effect.sync(() => {
        byName.set(entry.name, entry)
        return entry.name
      }),
    all: Effect.sync(() => Array.fromIterable(byName.values()))
  })
})

const encodeJson = /*#__PURE__*/ Schema.encodeResult(Json)
/** A value as a literal in an entry's code. */
const literal = (value: unknown): string => Result.getOrThrow(encodeJson(value))

const entryOf = (name: string, body: string, group: string = name): Entry => ({ name, body, group })

/** The board with the page's own drags, the island an example with `drag` names: the boards share their chunks. */
export const ownBoardEntry = (island: string): Entry =>
  entryOf(`board-${island}`, `import { hydrateAll } from "../src/islands/${island}.ts"\nhydrateAll()\n`, "boards")

/** The board of a type's drags. */
export const typeBoardEntry = (key: Key): Entry =>
  entryOf(
    `board-${key}`,
    `import { ${
      exportOf[key]
    } } from "effect-diagram/types/${key}"\nimport { hydrateAll } from "../src/islands/Board.ts"\nhydrateAll(${
      exportOf[key]
    })\n`,
    "boards"
  )

/** An island an example names (`island`), which starts on first use under its drawing. */
export const sheetIslandEntry = (island: string): Entry =>
  entryOf(
    String.toLowerCase(island),
    `import { onFirstUse } from "../src/islands/load.ts"\nonFirstUse(${
      literal(island)
    }, false, () => import("../src/islands/${island}.ts"))\n`
  )

/** The room's island, the slider alone (its forms are the one-liner's, drawn by the build): every type page's. */
export const roomEntry: Entry = entryOf(
  "room",
  `import { onFirstUse } from "../src/islands/load.ts"\nonFirstUse("Room", false, () => import("../src/islands/Room.ts"))\n`
)

/**
 * The room's morph (islands/RoomMorph.ts), which the room imports by URL when it first moves (Room.morphEntry): a
 * group of its own, so it shares no chunk with the room's island. Bundled together, their common code splits into a
 * chunk of its own, and the room's loader, which every type page loads up front, carries a preload map for it.
 */
export const morphEntry: Entry = entryOf(Room.morphEntry, `export * from "../src/islands/RoomMorph.ts"\n`)

/** The old gallery's search, which starts on first use, or at once when the page's URL asks a search. */
export const galleryEntry: Entry = entryOf(
  "gallery",
  `import { asked, onFirstUse } from "../src/islands/load.ts"\nonFirstUse("Gallery", asked(${
    literal(Gallery.searchKeys)
  }), () => import("../src/islands/Gallery.ts"))\n`
)

/** The masonry of a page's cards, on the design system's stylesheet. */
export const masonryEntry: Entry = entryOf("masonry", `import "../src/islands/masonry.ts"\n`)

/** The room's width on a page on the design system's stylesheet. */
export const roomWidthEntry: Entry = entryOf("room-width", `import "../src/islands/roomWidth.ts"\n`)

/** The scripts a page on the design system's stylesheet loads: the masonry's, and the room's, where it has one. */
export const uiEntries = (html: string): ReadonlyArray<string> => [
  ...(String.includes(html, `class="masonry"`) ? [masonryEntry.name] : []),
  ...(String.includes(html, `class="room"`) ? [roomWidthEntry.name] : [])
]

/** A type's reader for the playground, a module of its own that its entry imports when a text names the type. */
export const readerOf = (key: Key): { readonly name: string; readonly body: string } => ({
  name: `play-${key}`,
  body: `export { mermaid as codec } from "effect-diagram/types/${key}/mermaid"\n`
})

/** The playground, with every type's reader (`readerOf`) to import when a text names the type. */
export const playEntry: Entry = entryOf(
  "play",
  `import { asked, onFirstUse } from "../src/islands/load.ts"\nimport { fromExample } from "../src/islands/playExample.ts"\nawait fromExample()\nconst loaders = {\n  read: () => import("../src/islands/PlayRead.ts"),\n  types: {\n${
    Array.join(Array.map(keys, (k) => `    ${literal(k)}: () => import("./${readerOf(k).name}.ts")`), ",\n")
  }\n  }\n}\nonFirstUse("Play", asked(${
    literal(Play.searchKeys)
  }), () => import("../src/islands/Play.ts").then((m) => ({ start: m.start(loaders) })))\n`
)
