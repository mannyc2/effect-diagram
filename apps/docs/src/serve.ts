/**
 * A preview of apps/docs/dist as a static host serves it: `/e/<id>` answers with `e/<id>.html`, `/` with
 * `index.html`, every other path with its file. No build, no reload: run `bun run docs:build` first.
 *
 *   bun apps/docs/src/serve.ts [port]
 */
import * as BunHttpServer from "@effect/platform-bun/BunHttpServer"
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpServer from "effect/http/HttpServer"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as String from "effect/String"

const port = globalThis.Number(process.argv[2] ?? 4321)

/** A path's escapes decoded; none where they are malformed. */
const decoded = Option.liftThrowable(decodeURIComponent)

/** The texts a browser shows as text: the pages' Markdown twins, llms.txt, a diagram's Mermaid. */
const plainText = [".md", ".txt", ".mmd"]

/** The file a path names under dist: itself, else its `.html`, else its folder's `index.html`; none outside dist. */
const fileFor = Effect.fnUntraced(function*(pathname: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dist = path.resolve(import.meta.dir, "../dist")
  const prefix = String.endsWith(dist, path.sep) ? dist : `${dist}${path.sep}`
  const clean = Option.map(decoded(pathname), (p) => String.replace(path.normalize(p), /^(\.\.[/\\])+/, ""))
  if (Option.isNone(clean)) return Option.none<string>()
  for (const candidate of [clean.value, `${clean.value}.html`, path.join(clean.value, "index.html")]) {
    const full = path.resolve(dist, `.${path.sep}${candidate}`)
    if (full !== dist && !String.startsWith(full, prefix)) continue
    const info = yield* Effect.option(fs.stat(full))
    if (Option.isSome(info) && info.value.type === "File") return Option.some(full)
  }
  return Option.none<string>()
})

const respond = Effect.gen(function*() {
  const request = yield* HttpServerRequest.HttpServerRequest
  const url = HttpServerRequest.toURL(request)
  const file = yield* Option.match(url, {
    onNone: () => Effect.succeed(Option.none<string>()),
    onSome: (u) => fileFor(u.pathname)
  })
  if (Option.isNone(file)) return HttpServerResponse.text("Not found", { status: 404 })
  const plain = Array.some(plainText, (extension) => String.endsWith(file.value, extension))
  return yield* HttpServerResponse.file(file.value, plain ? { contentType: "text/plain; charset=utf-8" } : {})
})

/** Where the preview is, once it listens. */
const announce = Layer.effectDiscard(Effect.gen(function*() {
  const { address } = yield* HttpServer.HttpServer
  if (address._tag !== "UnixPathAddress") yield* Console.log(`docs preview: http://localhost:${address.port}`)
}))

Layer.mergeAll(HttpServer.serve(respond), announce).pipe(
  Layer.provide(BunHttpServer.layer({ port })),
  Layer.launch,
  BunRuntime.runMain
)
