/**
 * The homepage (homePage.ts), on the design system's stylesheet: an example of a type on a plate beside its Mermaid,
 * one in the room with every form it has and the file a change of form plays between, the install and the first
 * drawing as the package's README and its tests have them, and each area's featured example but the plate's on a
 * card. An example the homepage names that is no example of a type, or whose text is not Mermaid, stops the build.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as String from "effect/String"
import { HtmlServer } from "effect/ui/html"
import { areas } from "../areas.ts"
import { custom } from "../Example.ts"
import { type HomeContent, homeMd, HomePage, installOf, plateId, roomId } from "../homePage.ts"
import type { Site } from "../views.ts"
import type { Built } from "./examples.ts"
import { cardOf, featuredForms } from "./examplesPages.ts"
import { masonryEntry, roomWidthEntry } from "./islands.ts"
import { emit, once, uiSheet } from "./pages.ts"
import { BuildError, builtFrom, Folders } from "./site.ts"
import { formsFile } from "./typePages.ts"

const ofType = (ofTypes: ReadonlyArray<Built>, id: string): Effect.Effect<Built, BuildError> =>
  Effect.mapError(
    Effect.fromOption(Array.findFirst(ofTypes, (b) => b.example.id === id)),
    () => new BuildError({ message: `the homepage draws ${id}, which is no example of a type` })
  )

const mermaidOf = (b: Built): Effect.Effect<string, BuildError> =>
  b.example.format === "mermaid"
    ? Effect.succeed(b.example.text)
    : Effect.fail(new BuildError({ message: `the homepage shows ${b.example.id}'s text as Mermaid` }))

export const homePage = Effect.fn("docs/build/home/homePage")(function*(site: Site, ofTypes: ReadonlyArray<Built>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { repo } = yield* Folders
  const install = installOf(yield* fs.readFileString(path.join(repo, "packages/effect-diagram/README.md")))
  if (install === undefined) {
    return yield* new BuildError({ message: "the package's README has no sh block under its ## Install" })
  }
  const plated = yield* ofType(ofTypes, plateId)
  const roomed = yield* ofType(ofTypes, roomId)
  const home: HomeContent = {
    plate: { card: cardOf(plated), forms: featuredForms(plated), text: yield* mermaidOf(plated) },
    room: { card: cardOf(roomed), forms: roomed.forms, file: yield* formsFile(roomId, roomed.forms) },
    install,
    first: {
      name: "first-drawing.ts",
      code: String.trim(yield* fs.readFileString(path.join(repo, "bench/fixtures/first-drawing.ts")))
    },
    examples: yield* Effect.forEach(
      Array.filter(areas, (a) => a.featured !== plateId && !a.types.includes(custom)),
      (a) => Effect.map(ofType(ofTypes, a.featured), cardOf),
      { concurrency: 1 }
    )
  }
  yield* emit(
    {
      path: "/",
      file: "index.html",
      entries: [masonryEntry.name, roomWidthEntry.name],
      stylesheet: uiSheet,
      mdText: homeMd(home)
    },
    HtmlServer.renderToHtml(HomePage(builtFrom(site), home), {}, once),
    []
  )
})
