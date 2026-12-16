// Load only the grammar a text needs. The first word after any front matter and comments names the type (`wanted`,
// from the words each type is named by, which the build writes into the playground's page), that type's reader is
// imported then, and `Mermaid.read` reads with the readers at hand. A text whose reader is not among them fails as a
// typed `DiagramError`: its reason is `Unreadable`, holding a `syntax` problem that says no reader here takes its word.
import * as Mermaid from "effect-diagram/Mermaid"
import * as Effect from "effect/Effect"
import { wanted } from "../../src/readers.ts"
import type { Key } from "../../src/types.ts"
import { words } from "../../src/types.ts"

// oxlint-disable-next-line typescript/no-explicit-any -- one record holds every type's codec
type Codec = Mermaid.Codec<any>

/** The readers this page can load, each a module of its own that is imported only when a text names its type. */
const loaders: Partial<Record<Key, Effect.Effect<Codec>>> = {
  sequence: Effect.promise(() => import("effect-diagram/types/sequence/mermaid")).pipe(Effect.map((m) => m.mermaid)),
  flowchart: Effect.promise(() => import("effect-diagram/types/flowchart/mermaid")).pipe(Effect.map((m) => m.mermaid))
}

/** The types a text names, before any reader loads. */
export const named = (text: string): ReadonlyArray<Key> => wanted(text, "mermaid", undefined, words)

/** A page's readers: the ones it has loaded so far, at most one per loader, and reading with them. */
const pageReaders = () => {
  const loaded = new Map<Key, Codec>()
  const readLazily = Effect.fn("docs/format-lazy-grammars/readLazily")(function*(text: string) {
    for (const key of named(text)) {
      const load = loaders[key]
      if (load !== undefined && !loaded.has(key)) loaded.set(key, yield* load)
    }
    return { loaded: [...loaded.keys()], read: Mermaid.read([...loaded.values()])(text) }
  })
  const readWithLoaded = (text: string) => Mermaid.read([...loaded.values()])(text)
  return { readLazily, readWithLoaded }
}

const page = pageReaders()

/** Loads the readers a text names (each once) and reads it; what loaded, and the read. */
export const readLazily = page.readLazily

/** Reads with only the readers already loaded: a text of another type fails, typed. */
export const readWithLoaded = page.readWithLoaded
