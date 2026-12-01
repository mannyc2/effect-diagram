/**
 * The names the bytes count gives a build's chunks. Bun makes a chunk's name with its modules' paths as the build
 * reads them, from the folder it runs in, and a page's first load holds the names of the chunks it loads now and
 * later, so with Bun's names the same files built from another folder, or from a copy, weighed a few bytes more or
 * less. Here each chunk is named by the modules it holds, each by its path from the entry's folder, or from
 * node_modules for a package's: the same files get the same names from any folder or copy, a change to what a chunk
 * says leaves its name, as it leaves the first load's bytes, and two chunks never share one. Each name is as long as
 * the one Bun gave, so the minified bytes are Bun's. It reads no Bun global, so a test under Node can load it.
 */
import { createHash } from "node:crypto"
import { relative } from "node:path"

/** One file a build wrote: the name Bun gave it, where it has one, its text, and the modules it holds by their full paths. */
export type Chunk = Readonly<{ name: string | null; text: string; modules: ReadonlyArray<string> }>

/** A module's path as a chunk's name reads it: from node_modules for a package's, or else from the entry's folder. */
const placed = (module: string, from: string): string => {
  const at = module.lastIndexOf("node_modules/")
  return at >= 0 ? module.slice(at) : relative(from, module)
}

/** The texts of a build's chunks, each name Bun gave written as the one its chunk's modules give, from the entry's folder. */
export const renamed = (chunks: ReadonlyArray<Chunk>, from: string): ReadonlyArray<string> => {
  const bun = chunks.flatMap(({ name }) => (name === null ? [] : [name]))
  if (bun.length === 0) return chunks.map(({ text }) => text)
  const found = new RegExp(`(?<![\\w$])(?:${bun.join("|")})(?![\\w$])`, "g")
  const names = new Map(
    chunks.flatMap(({ name, modules }) => {
      if (name === null) return []
      const held = modules.map((module) => placed(module, from)).sort().join("\n")
      const hash = BigInt(`0x${createHash("sha256").update(held).digest("hex")}`).toString(36)
      return [[name, hash.padStart(name.length, "0").slice(-name.length)] as const]
    })
  )
  return chunks.map(({ text }) => text.replace(found, (name) => names.get(name) ?? name))
}
