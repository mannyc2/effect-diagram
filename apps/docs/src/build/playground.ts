/**
 * The playground, /play: text in, the drawing and its problems out. Its entry imports a type's reader, a module of
 * its own, when a text names the type.
 */
import * as Effect from "effect/Effect"
import { HtmlServer } from "effect/ui/html"
import * as Character from "../character/pages.ts"
import { formats } from "../Example.ts"
import * as Play from "../islands/Play.ts"
import { playMd } from "../markdown.ts"
import { playProps } from "../playStart.ts"
import { keys } from "../types.ts"
import { PlayPage, type Site } from "../views.ts"
import { Entries, playEntry, readerOf } from "./islands.ts"
import { emit, once } from "./pages.ts"
import { generate } from "./site.ts"

export const playground = Effect.fn("docs/build/playground/playground")(function*(site: Site) {
  yield* Effect.forEach(keys, (key) => {
    const reader = readerOf(key)
    return generate(reader.name, reader.body)
  }, { concurrency: 1, discard: true })
  const entry = yield* (yield* Entries).add(playEntry)
  const rendered = yield* Play.render("play", playProps())
  yield* emit(
    { path: "/play", file: "play.html", entries: [entry], mdText: playMd(formats) },
    HtmlServer.renderToHtml(PlayPage(site), {}, once),
    [{ key: "play", rendered, deferred: true }],
    Character.playFacts
  )
})
