/** The registry: every folder under src/types, once and in order, each by that folder's own Mermaid module. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import { VERSION } from "effect-diagram/types/info"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import pkg from "../../types/package.json" with { type: "json" }
import { files } from "./host.ts"

/** The folders under src/types, sorted: a file there has a dot in its name, a folder none. */
const listed = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const names = yield* fs.readDirectory(path.join(import.meta.dirname, "../src/types"))
  return Array.filter(names, (name) => !String.includes(name, ".")).sort()
}).pipe(Effect.provide(Layer.merge(files, Path.layer)))

const readScene = Schema.decodeUnknownResult(Scene.Schema)

describe("Types", () => {
  it("says the version that is published, which an info diagram draws", () => expect(VERSION).toBe(pkg.version))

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

  it.effect("each type draws its example as a scene that Scene.Schema takes as it is, at any width", () =>
    Effect.gen(function*() {
      for (const { diagram } of Types.all) {
        const model = yield* Schema.encodeUnknownEffect(diagram.schema)(diagram.guide.example)
        for (const options of [{}, { width: 320 }, { width: 640 }]) {
          const { scene } = yield* Diagram.drawUnknown(diagram, model, options)
          const wrong = Option.map(Result.getFailure(readScene(scene)), String.String)
          expect([diagram.name, options, wrong]).toEqual([diagram.name, options, Option.none()])
        }
      }
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("layer serves every codec, in folder order", () =>
    Effect.gen(function*() {
      const served = yield* Diagram.Types
      expect(served).toHaveLength(Types.all.length)
      expect(Array.every(served, (codec, i) => codec === Types.all[i])).toBe(true)
    }).pipe(Effect.provide(Types.layer)))
})
