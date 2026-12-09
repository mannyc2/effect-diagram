/** The registry: every folder under src/types, once and in order, each by that folder's own Mermaid module. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as String from "effect/String"
import { files } from "./host.ts"

/** The folders under src/types, sorted: a file there has a dot in its name, a folder none. */
const listed = Effect.gen(function*() {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const names = yield* fs.readDirectory(yield* path.fromFileUrl(new URL("../src/types", import.meta.url)))
  return Array.filter(names, (name) => !String.includes(name, ".")).sort()
}).pipe(Effect.provide(Layer.merge(files, Path.layer)))

describe("Types", () => {
  it.effect("holds every folder under src/types, in order: a type that lands is registered", () =>
    Effect.gen(function*() {
      const folders = yield* listed
      expect(Types.folders).toEqual(folders)
      expect(Array.every(folders, Types.isFolder)).toBe(true)
      expect(Types.isFolder("toString")).toBe(false)
    }))

  it.effect("gives each folder its own Mermaid module, and every codec once", () =>
    Effect.gen(function*() {
      const folders = yield* listed
      for (const folder of Types.folders) {
        const own = yield* Effect.promise(() => import(`../src/types/${folder}/mermaid.ts`))
        expect(Types.byFolder[folder].mermaid).toBe(own.mermaid)
        expect(Types.byFolder[folder].grammar).toBe(own.grammar)
      }
      expect(new Set(Array.map(Types.all, (codec) => codec.diagram.name)).size).toBe(folders.length)
    }))

  it.effect("layer serves every codec, in folder order", () =>
    Effect.gen(function*() {
      const served = yield* Diagram.Types
      expect(served).toHaveLength(Types.all.length)
      expect(Array.every(served, (codec, i) => codec === Types.all[i])).toBe(true)
    }).pipe(Effect.provide(Types.layer)))
})
