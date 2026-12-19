/**
 * A preview of apps/docs/dist as a static host serves it: `/e/<id>` answers with `e/<id>.html`, `/` with
 * `index.html`, every other path with its file. As it is, no build: run `bun run docs:build` first.
 *
 *   bun apps/docs/src/serve.ts [port]
 *
 * With `--watch` it builds, and builds again whenever a file under guides, examples, src, tours or scripts changes
 * (src/watch.ts: the build is a layer kept in a `LayerRef`, spec 07 §2.4). The build is a process of its own, so every
 * module it imports is read anew. A request waits for the build under way, so a page reloaded after a save is never
 * half-written, and a build that fails answers every page with what it said until the next change.
 *
 *   bun apps/docs/src/serve.ts [port] --watch
 */
import * as BunHttpServer from "@effect/platform-bun/BunHttpServer"
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as HttpServer from "effect/http/HttpServer"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as NetAddress from "effect/net/NetAddress"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Result from "effect/Result"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { changes, fresh } from "./watch.ts"

const args = process.argv.slice(2)
const watching = args.includes("--watch")
const port = globalThis.Number(Array.findFirst(args, (arg) => /^\d+$/.test(arg)).pipe(Option.getOrElse(() => "4321")))

/** The site as a build left it: the line the build ended with, or what it said as it failed. */
class Built extends Context.Service<Built, Result.Result<string, string>>()("docs/Built") {}

/**
 * The build, run as `bun run docs:build` runs it, in a process of its own: a module changed since the last build is
 * read anew. It never fails as a layer: a build that fails is a `Built` that says why, kept until the next change, so
 * a page asked for meanwhile does not start the build again.
 */
const layerBuilt = Layer.effect(
  Built,
  Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const path = yield* Path.Path
    const build = yield* spawner.spawn(
      ChildProcess.make("bun", ["--conditions=@effect-diagram/source", "src/build.ts"], {
        cwd: path.resolve(import.meta.dir, ".."),
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe"
      })
    )
    const [out, err, code] = yield* Effect.all([
      Stream.mkString(Stream.decodeText(build.stdout)),
      Stream.mkString(Stream.decodeText(build.stderr)),
      build.exitCode
    ], { concurrency: 3 })
    return code === 0 ? Result.succeed(String.trim(out)) : Result.fail(String.trim(`${err}\n${out}`))
  }).pipe(Effect.scoped, Effect.catch((e) => Effect.succeed(Result.fail(`the build did not run: ${e.message}`))))
)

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

const respondStatic = Effect.gen(function*() {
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

/** What a build said, on the terminal. */
const said = (exit: Exit.Exit<Context.Context<Built>>) =>
  Exit.match(exit, {
    onFailure: () => Effect.void,
    onSuccess: (context) =>
      Result.match(Context.get(context, Built), {
        onFailure: (why) => Console.error(`docs preview: the build failed\n${why}`),
        onSuccess: (line) => Console.log(line)
      })
  })

/**
 * The preview under `--watch`: each request first takes the build there is, waiting for the one under way, and
 * answers with what that build said where it failed.
 */
const serveFresh = Layer.unwrap(Effect.gen(function*() {
  const path = yield* Path.Path
  const watched = changes(path.resolve(import.meta.dir, "..")).pipe(
    Stream.tapError((e) => Console.error(`docs preview: the sources are not watched: ${e.message}`)),
    Stream.orDie
  )
  const { read } = yield* fresh(layerBuilt, watched, said)
  return HttpServer.serve(Effect.scoped(Effect.flatMap(read, (context) =>
    Result.match(Context.get(context, Built), {
      onFailure: (why) => Effect.succeed(HttpServerResponse.text(`The docs build failed.\n\n${why}`, { status: 500 })),
      onSuccess: () => respondStatic
    }))))
}))

/** The preview's answer: the files as they are, or under `--watch` the files of a build kept fresh. */
const respond = watching ? serveFresh : HttpServer.serve(respondStatic)

/** Where the preview is, once it listens. */
const announce = Layer.effectDiscard(Effect.gen(function*() {
  const { address } = yield* HttpServer.HttpServer
  if (!NetAddress.isUnixPathAddress(address)) yield* Console.log(`docs preview: http://localhost:${address.port}`)
}))

Layer.mergeAll(respond, announce).pipe(
  Layer.provide(BunHttpServer.layer({ port })),
  Layer.provide(BunServices.layer),
  Layer.launch,
  BunRuntime.runMain
)
