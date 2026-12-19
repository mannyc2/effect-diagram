/**
 * `dev profile`: profiles with the runtimes' own samplers, and says where the time or the bytes went. Dev-only: this
 * folder is not among the package's `files`, so the published command has none of it.
 *
 *   effect-diagram dev profile run [--heap] [--source] [--name <label>] -- <bun script> [args...]
 *   effect-diagram dev profile vitest [--heap] [--main] [--name <label>] -- <vitest args: a test file, --project laws>
 *   effect-diagram dev profile top <file.cpuprofile | file.heapprofile | folder> [--limit 25] [--match <text>] [--json]
 *   effect-diagram dev profile open <file> [--port <n>]
 *
 * `run` runs a script under `bun --cpu-prof` (what follows `--` goes to bun as written, so a bun flag may come before
 * the script); `--source` adds `--conditions=@effect-diagram/source`, so the packages run from their TypeScript, with
 * no build, and the profile names its lines. `--heap` adds `--heap-prof`: Bun 1.4.2 writes a `.heapprofile` that is a
 * V8 heap snapshot (the live objects at exit, with no call tree), which Chrome's Memory panel loads once the file is
 * named `.heapsnapshot`.
 *
 * `vitest` runs vitest under Node (the login shell's: outside one, `node` here is a bun shim) with its workers
 * profiled: `node --cpu-prof --cpu-prof-dir=<folder> vitest.mjs run --pool=forks --no-file-parallelism`, one worker
 * process a test file, each writing its profile as it exits. The flags are Node's own because vitest 5.1.2 hands its
 * process's `--cpu-prof*` and `--heap-prof*` flags on to every worker, while the `--execArgv` its "Profiling Test
 * Performance" guide gives reaches no project of a config that declares `projects`, as the root one does (`execArgv`
 * is not among the options a project takes from the command line). Vitest's own process is profiled with them
 * (collecting, transforming): its profile is moved to `<folder>/main`, and summarized too under `--main`. `--heap`
 * adds Node's `--heap-prof` (V8's sampling profile: the bytes allocated, by call stack).
 *
 * Profiles land in `.cache/profiles/<label>/` under the repository's root (gitignored), the label `--name`'s (a new
 * one each run) or the time and the script's name. Each run ends with `top`'s summary: the functions by self time and
 * by inclusive time (a function's own samples, and those of everything under it, recursion counted once), several
 * profiles of a run summed; `--limit` and `--match` (only the functions whose name or file includes the text:
 * `--match packages/` leaves the runtime's frames out) hold for `run` and `vitest` too. `open` serves one profile to a
 * browser on the Mac, for speedscope's flame graph or Chrome DevTools.
 *
 * A function's line is the one the runtime ran, not always the source's: Bun's is within a line or two of the
 * TypeScript, while under vitest it is a line of the module as Vite transformed it (comments and types gone), tens of
 * lines before the source's. The names hold in both. Without `--source` a bun script runs the packages' `dist`
 * (`bun run build` first), and the profile names its JavaScript.
 *
 * A failure is one line (`CliError.UserError`), which `Command.runWith` prints before the command exits 1.
 */
import * as Array from "effect/Array"
import * as Argument from "effect/cli/Argument"
import * as CliError from "effect/cli/CliError"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Match from "effect/Match"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Profiles from "./profiles.ts"

/** The condition under which the packages resolve to their TypeScript. */
const SOURCE = "@effect-diagram/source"

/** The repository's root: four folders up from this one (`apps/cli/src/dev`). */
const rootOf = Effect.map(Effect.service(Path.Path), (path) => path.resolve(import.meta.dirname, "../../../.."))

/** A failure as the one line the command says. */
const stop = (message: string): CliError.UserError =>
  new CliError.UserError({ cause: message, userMessage: `profile: ${message}` })

const isUserError = Schema.is(CliError.UserError)

/** Whatever else fails under a subcommand (a file that cannot be read or written, a program that cannot start), said. */
const said = <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, CliError.UserError, R> =>
  Effect.mapError(self, (error) =>
    isUserError(error)
      ? error
      : stop(PlatformError.isPlatformError(error) ? error.reason.message : globalThis.String(error)))

const pretty = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

const isProfile = (name: string): boolean => /\.(cpuprofile|heapprofile|heapsnapshot)$/.test(name)

/** The code a run exited with: 1 when a signal ended it. */
const codeOf = Match.typeTags<ChildProcessSpawner.ExitStatus, number>()({
  Exited: (status) => status.code,
  Signaled: () => 1
})

/** A program run to its end with this terminal as its own: its exit code, and the process it ran as. */
const exec = Effect.fn("effect-diagram/Cli/dev/profile/exec")(function*(
  cmd: Array.NonEmptyReadonlyArray<string>,
  cwd?: string
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const child = yield* spawner.spawn(
    ChildProcess.make(Array.headNonEmpty(cmd), Array.tailNonEmpty(cmd), {
      cwd,
      extendEnv: true,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit"
    })
  )
  return { code: codeOf(yield* child.exitStatus), pid: child.pid }
}, Effect.scoped)

/** What a summary is asked for: how many functions, which of them, and whether as JSON. */
interface Shown {
  readonly limit: number
  readonly match: Option.Option<string>
  readonly json: boolean
}

/**
 * The folder a run's profiles go to, made: `--name`'s, else the time (UTC, to the second) and what is run. A folder
 * that holds something already is refused: a summary sums the profiles of its folder, and would sum two runs.
 */
const folderFor = Effect.fn("effect-diagram/Cli/dev/profile/folderFor")(function*(
  what: string,
  name: Option.Option<string>
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const stamp = String.replace(String.slice(0, 19)(DateTime.formatIso(yield* DateTime.now)), /[-:]/g, "")
  const slug = String.replace(path.basename(what, path.extname(what)), /[^\w.-]+/g, "-")
  const label = Option.getOrElse(name, () => `${String.replace(stamp, "T", "-")}-${slug}`)
  const dir = path.join(yield* rootOf, ".cache/profiles", label)
  yield* fs.makeDirectory(dir, { recursive: true })
  if (Array.isReadonlyArrayNonEmpty(yield* fs.readDirectory(dir))) {
    return yield* stop(`${dir} holds an earlier run's profiles: give this run another --name`)
  }
  return dir
})

/** One profile read and tallied; none, with a line on stderr, for a file that is no profile. */
const tallied = Effect.fn("effect-diagram/Cli/dev/profile/tallied")(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  const read = yield* Effect.result(Effect.flatMap(fs.readFileString(file), Profiles.decode))
  if (Result.isFailure(read)) {
    yield* Console.error(`profile: ${file} is no profile this reads (${String.slice(0, 200)(read.failure.message)})`)
    return Option.none<Profiles.Tally>()
  }
  return Option.some(Profiles.tally(read.success, yield* rootOf))
})

/** The profiles at `target`: the file itself, or the profiles in the folder (not those of its folders), in name order. */
const profilesAt = Effect.fn("effect-diagram/Cli/dev/profile/profilesAt")(function*(target: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  if (!(yield* fs.exists(target))) return Array.empty<string>()
  if ((yield* fs.stat(target)).type !== "Directory") return [target]
  const names = Array.sort(Array.filter(yield* fs.readDirectory(target), isProfile), String.Order)
  return Array.map(names, (name) => path.join(target, name))
})

/** What a group of profiles is called in the report. */
const groupName = (tally: Profiles.Tally): string =>
  tally.kind === "cpu" ? "CPU" : tally.inclusive ? "heap (sampled allocations)" : "heap (snapshot: live objects)"

/**
 * The summary of the profiles at `target`: each file's total, then the top functions of each kind of profile found,
 * several files of a kind summed (a vitest run's workers). `--json` prints the same as one JSON value.
 */
const report = Effect.fn("effect-diagram/Cli/dev/profile/report")(function*(target: string, shown: Shown) {
  const path = yield* Path.Path
  const root = yield* rootOf
  const limit = shown.limit > 0 ? shown.limit : 25
  const files = yield* profilesAt(target)
  const read = yield* Effect.forEach(
    files,
    (file) => Effect.map(tallied(file), Option.map((tally) => ({ file: path.relative(root, file), tally }))),
    { concurrency: 1 }
  )
  const found = Array.getSomes(read)
  if (found.length === 0) return yield* stop(`no profile at ${target}`)
  const groups = Array.groupBy(found, ({ tally }) => groupName(tally))
  const tops = Array.flatMap(
    Record.toEntries(groups),
    ([name, group]) =>
      Option.match(Profiles.merge(Array.map(group, ({ tally }) => tally)), {
        onNone: () => [],
        onSome: (merged) => [{
          name,
          files: Array.map(group, ({ file }) => file),
          top: Profiles.top(merged, limit, Option.getOrUndefined(shown.match))
        }]
      })
  )
  if (shown.json) return yield* Console.log(yield* pretty(tops))
  for (const { files: from, name, top } of tops) {
    yield* Console.log(`\n${name}: ${from.length === 1 ? from[0] ?? "" : `${from.length} profiles, summed`}`)
    if (from.length > 1) yield* Console.log(Array.join(Array.map(from, (file) => `  ${file}`), "\n"))
    yield* Console.log(Profiles.format(top))
  }
})

/** How to see a profile as a flame graph, said after a summary in text. */
const hint = (shown: Shown): Effect.Effect<void> =>
  shown.json
    ? Effect.void
    : Console.log("\nflame graph: effect-diagram dev profile open <one of the files above>")

/** What a run is named for, when it has no `--name`: the first of its arguments that is no flag. */
const subject = (args: ReadonlyArray<string>, otherwise: string): string =>
  Option.getOrElse(Array.findFirst(args, (arg) => !String.startsWith("-")(arg)), () => otherwise)

/** `run`: a bun script under `--cpu-prof` (and `--heap-prof`), then its profiles' summary. */
const runBun = Effect.fn("effect-diagram/Cli/dev/profile/run")(function*(given: {
  readonly heap: boolean
  readonly source: boolean
  readonly name: Option.Option<string>
  readonly limit: number
  readonly match: Option.Option<string>
  readonly json: boolean
  readonly program: ReadonlyArray<string>
}) {
  const dir = yield* folderFor(subject(given.program, "run"), given.name)
  const { code } = yield* exec([
    process.execPath,
    ...(given.source ? [`--conditions=${SOURCE}`] : []),
    "--cpu-prof",
    `--cpu-prof-dir=${dir}`,
    ...(given.heap ? ["--heap-prof", `--heap-prof-dir=${dir}`] : []),
    ...given.program
  ])
  yield* Console.log(`\nprofile: exit ${code}, profiles in ${dir}`)
  yield* report(dir, given)
  yield* hint(given)
  if (code !== 0) return yield* stop(`the program exited ${code}`)
})

/**
 * `vitest`: vitest under the login shell's Node, one forked worker a file and one file at a time, every process
 * profiled by Node's own flags; vitest's own profile is then set apart in `main`, and the workers' summed.
 */
const runVitest = Effect.fn("effect-diagram/Cli/dev/profile/vitest")(function*(given: {
  readonly heap: boolean
  readonly main: boolean
  readonly name: Option.Option<string>
  readonly limit: number
  readonly match: Option.Option<string>
  readonly json: boolean
  readonly args: ReadonlyArray<string>
}) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* rootOf
  const dir = yield* folderFor(subject(given.args, "vitest"), given.name)
  const main = path.join(dir, "main")
  // `exec` makes the shell become Node, so the process spawned here is vitest's own.
  const { code, pid } = yield* exec([
    "bash",
    "-lc",
    "exec node \"$@\"",
    "node",
    "--cpu-prof",
    `--cpu-prof-dir=${dir}`,
    ...(given.heap ? ["--heap-prof", `--heap-prof-dir=${dir}`] : []),
    path.join(root, "node_modules/vitest/vitest.mjs"),
    "run",
    "--pool=forks",
    "--no-file-parallelism",
    ...given.args
  ], root)
  // Node names a profile for the process that wrote it: `CPU.<date>.<time>.<pid>.<thread>.<n>.cpuprofile`.
  const mine = Array.filter(yield* profilesAt(dir), (file) => String.includes(`.${pid}.`)(path.basename(file)))
  yield* fs.makeDirectory(main, { recursive: true })
  yield* Effect.forEach(mine, (file) => fs.rename(file, path.join(main, path.basename(file))), {
    concurrency: 1,
    discard: true
  })
  yield* Console.log(`\nprofile: exit ${code}, the workers' profiles in ${dir}, vitest's own in ${main}`)
  yield* report(dir, given)
  if (given.main) {
    yield* Console.log("\nvitest's own process:")
    yield* report(main, given)
  }
  yield* hint(given)
  if (code !== 0) return yield* stop(`vitest exited ${code}`)
})

/** The ports a server tries without `--port`: 4780 up (mirrored to the Mac, as 1024–32767 are). */
const PORTS = Array.range(4780, 4799)

/** A server of one file on a local port, for a browser elsewhere to fetch: any origin may read it. */
const served = (file: string, port: Option.Option<number>) => {
  const headers = {
    "access-control-allow-origin": "*",
    "access-control-allow-private-network": "true",
    "content-type": "application/json"
  }
  const listen = (at: number) =>
    Effect.try({
      try: () =>
        Bun.serve({
          hostname: "127.0.0.1",
          port: at,
          fetch: (request) =>
            request.method === "OPTIONS"
              ? new Response(null, { status: 204, headers })
              : new Response(Bun.file(file), { headers })
        }),
      catch: (cause) => `port ${at}: ${globalThis.String(cause)}`
    })
  const ports = Option.match(port, { onNone: () => PORTS, onSome: (asked) => [asked] })
  return Effect.acquireRelease(
    Effect.firstSuccessOf(Array.map(ports, listen)),
    (server) => Effect.promise(() => server.stop(true))
  ).pipe(Effect.map((server) => server.port ?? 0))
}

/** The address a local port has on the Mac (`dev-url`), else its address here. */
const macUrl = Effect.fn("effect-diagram/Cli/dev/profile/macUrl")(
  function*(port: number) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const child = yield* spawner.spawn(ChildProcess.make("dev-url", [`${port}`], { stdin: "ignore", stderr: "ignore" }))
    const out = String.trim(yield* Stream.mkString(Stream.decodeText(child.stdout)))
    const code = codeOf(yield* child.exitStatus)
    return code === 0 && String.isNonEmpty(out) ? out : yield* Effect.fail("no dev-url")
  },
  Effect.scoped,
  (found, port) => Effect.orElseSucceed(found, () => `http://localhost:${port}`)
)

/** `open`: one profile served until interrupted, with the links that show it. */
const open = Effect.fn("effect-diagram/Cli/dev/profile/open")(function*(given: {
  readonly file: string
  readonly port: Option.Option<number>
}) {
  const path = yield* Path.Path
  const file = path.resolve(given.file)
  const name = path.basename(file)
  const port = yield* Effect.mapError(served(file, given.port), (why) => stop(`no port to serve on (${why})`))
  const url = `${yield* macUrl(port)}/${encodeURIComponent(name)}`
  const snapshot = String.endsWith(".heapprofile")(name) || String.endsWith(".heapsnapshot")(name)
  yield* Console.log(Array.join([
    `serving ${path.relative(yield* rootOf, file)} on 127.0.0.1:${port} until interrupted`,
    `  on the Mac:  ${url}`,
    ...(snapshot ? [] : [
      `  speedscope:  https://www.speedscope.app/#profileURL=${encodeURIComponent(url)}&title=${
        encodeURIComponent(name)
      }`,
      "               (the page fetches the profile from this server in the browser; nothing is uploaded)"
    ]),
    `  Chrome:      scp gpu:${file} . ; then DevTools > ${
      snapshot
        ? "Memory > Load profile (a Bun .heapprofile is a heap snapshot: name it .heapsnapshot first)"
        : "Performance > Load profile"
    }`
  ], "\n"))
  return yield* Effect.never
}, Effect.scoped)

const toggle = (name: string, description: string) =>
  Flag.withDefault(Flag.withDescription(Flag.Boolean(name), description), false)

const heap = (what: string) => toggle("heap", what)
const name = Flag.optional(Flag.withDescription(
  Flag.String("name"),
  "The run's folder under .cache/profiles: a new one each run. The time and what is run, unless given"
))
const shown = {
  limit: Flag.withDefault(Flag.withDescription(Flag.Int("limit"), "How many functions each table lists"), 25),
  match: Flag.optional(Flag.withDescription(
    Flag.String("match"),
    "Only the functions whose name or file includes this text: `packages/` leaves the runtime's frames out"
  )),
  json: toggle("json", "The summary as one JSON value")
}

const run = Command.make("run", {
  heap: heap("A heap profile too (`--heap-prof`): Bun's is a snapshot of the live objects at exit"),
  source: toggle("source", `Run the packages from their TypeScript (--conditions=${SOURCE}): no build, source lines`),
  name,
  ...shown,
  program: Argument.withDescription(
    Argument.atLeast(Argument.String("program"), 1),
    "After `--`: the bun script and its arguments, given to bun as written"
  )
}, (given) => said(runBun(given))).pipe(
  Command.withDescription("Runs a bun script under `bun --cpu-prof`, then says where the time went.")
)

const vitest = Command.make("vitest", {
  heap: heap("A heap profile too (Node's `--heap-prof`: the bytes allocated, by call stack)"),
  main: toggle("main", "Summarize vitest's own process too (collecting, transforming)"),
  name,
  ...shown,
  args: Argument.withDescription(
    Argument.variadic(Argument.String("args")),
    "After `--`: vitest's arguments, a test file or `--project laws -t packet`"
  )
}, (given) => said(runVitest(given))).pipe(
  Command.withDescription(
    "Runs vitest under Node with every worker profiled, one test file at a time, then says where the time went."
  )
)

const top = Command.make("top", {
  target: Argument.withDescription(
    Argument.Path("target"),
    "A .cpuprofile or .heapprofile, or a folder of them, whose profiles of a kind are summed"
  ),
  ...shown
}, (given) => said(Effect.andThen(report(given.target, given), hint(given)))).pipe(
  Command.withDescription("The functions of a profile by self cost and by inclusive cost.")
)

const openCommand = Command.make("open", {
  file: Argument.withDescription(Argument.File("file", { mustExist: true }), "The profile to serve"),
  port: Flag.optional(Flag.withDescription(Flag.Int("port"), "The port to serve on: the first free of 4780 to 4799"))
}, (given) => said(open(given))).pipe(
  Command.withDescription(
    "Serves one profile to a browser on the Mac until interrupted, with the links to speedscope and Chrome DevTools."
  )
)

/** `profile`: `run`, `vitest`, `top` and `open`. */
export const command = Command.make("profile").pipe(
  Command.withDescription(
    "CPU and heap profiles of a bun script or a vitest run, in .cache/profiles, and where their time or bytes went."
  ),
  Command.withSubcommands([run, vitest, top, openCommand])
)
