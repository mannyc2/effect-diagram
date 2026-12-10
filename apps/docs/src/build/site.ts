/**
 * The site the build makes (build.ts): its folders, emptied as the build starts; the facts its pages print; its files,
 * written under apps/docs/dist; and the error that fails the build where the site would be wrong.
 */
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Digest from "effect/crypto/Digest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import type { PlatformError } from "effect/PlatformError"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { appDir } from "../files.ts"
import type { Built } from "../shell.ts"
import { names } from "../types.ts"
import type { Site } from "../views.ts"

/** The site would be wrong (an example shown twice, a page that failed to render, ...): the build stops. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off -- tagged error class discriminated by _tag
export class BuildError extends /*#__PURE__*/ Schema.TaggedError<BuildError>()("BuildError", {
  message: Schema.String
}) {}

/** The build's folders. */
export class Folders extends /*#__PURE__*/ Context.Service<Folders, {
  /** The repository's root. */
  readonly repo: string
  /** apps/docs/dist: the site. */
  readonly dist: string
  /** apps/docs/.build: the modules the build writes for Bun to bundle (bundles.ts). */
  readonly gen: string
}>()("docs/build/site/Folders") {}

/** The folders, the site's and the generated modules' emptied first: nothing of an earlier build stays. */
export const layer: Layer.Layer<Folders, PlatformError, FileSystem.FileSystem | Path.Path> = /*#__PURE__*/ Layer.effect(
  Folders,
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dist = path.join(appDir, "dist")
    const gen = path.join(appDir, ".build")
    yield* fs.remove(dist, { recursive: true, force: true })
    yield* fs.remove(gen, { recursive: true, force: true })
    yield* fs.makeDirectory(gen, { recursive: true })
    return Folders.of({ repo: path.join(appDir, "../.."), dist, gen })
  })
)

/** Writes a file of the site, its folder made first. */
export const write = Effect.fn("docs/build/site/write")(function*(file: string, text: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const full = path.join((yield* Folders).dist, file)
  yield* fs.makeDirectory(path.dirname(full), { recursive: true })
  yield* fs.writeFileString(full, text)
})

const utf8 = new TextEncoder()

/** Writes a file of the site named by its content, so a browser may keep it (`assets/<name>-<hash>.json`): its URL. */
export const writeNamed = Effect.fn("docs/build/site/writeNamed")(function*(name: string, text: string) {
  const digest = yield* Digest.Digest
  const hash = yield* digest.digestHex(Digest.sha256, utf8.encode(text))
  const file = `assets/${name}-${String.slice(hash, 0, 10)}.json`
  yield* write(file, text)
  return `/${file}`
})

/** Writes a module of the build's own, `.build/<name>.ts`: an entry Bun bundles, or a module an entry imports. */
export const generate = Effect.fn("docs/build/site/generate")(function*(name: string, body: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* fs.writeFileString(path.join((yield* Folders).gen, `${name}.ts`), body)
})

/** JSON text, as `JSON.stringify` writes it. */
export const Json = /*#__PURE__*/ Schema.fromJsonString(Schema.Unknown)

/** A value as JSON text. */
export const toJson = /*#__PURE__*/ Schema.encodeEffect(Json)

const Package = /*#__PURE__*/ Schema.fromJsonString(Schema.Struct({ version: Schema.String }))

const decodePackage = /*#__PURE__*/ Schema.decodeEffect(Package)

/** A package's version, from its package.json. */
const versionOf = Effect.fnUntraced(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  const { version } = yield* decodePackage(yield* fs.readFileString(file))
  return version
})

/** What git prints in the repository, trimmed. Its errors print as they come, and the build stops where git fails. */
const git = (repo: string, args: ReadonlyArray<string>) =>
  Effect.scoped(Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(ChildProcess.make("git", args, { cwd: repo, stderr: "inherit" }))
    const out = yield* Stream.mkString(Stream.decodeText(handle.stdout))
    const code = yield* handle.exitCode
    if (code !== 0) return yield* new BuildError({ message: `git ${Array.join(args, " ")} exited with ${code}` })
    return String.trim(out)
  }))

/** The facts the pages print: the package's version, Effect's, and the commit the site is built from, with its day. */
export const facts: Effect.Effect<
  Site,
  BuildError | PlatformError | Schema.SchemaError,
  Folders | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
> = /*#__PURE__*/ Effect.gen(function*() {
  const { repo } = yield* Folders
  const path = yield* Path.Path
  return {
    version: yield* versionOf(path.join(repo, "packages/effect-diagram/package.json")),
    effect: yield* versionOf(path.join(repo, "node_modules/effect/package.json")),
    commit: yield* git(repo, ["rev-parse", "--short=8", "HEAD"]),
    day: yield* git(repo, ["log", "-1", "--format=%cs"]),
    names
  }
})

/** What the footer of a page on the design system says the pages were built from (shell.ts). */
export const builtFrom = (site: Site): Built => ({ commit: site.commit, day: site.day, effect: site.effect })
