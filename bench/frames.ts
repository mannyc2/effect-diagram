// MAP.md's drag budget, the part a browser has to time: a frame under 16 ms on a phone. This drives Chrome over
// its DevTools Protocol with a phone's screen and touch and the CPU slowed four times. It presses a part, moves it
// sixty times a second along a path and lets it go, with a trace recording. For the time the part is held and for
// the drop's motion it reports how far apart the page's frames came, and how long the page's main thread worked
// from one frame to the next. It also counts the pointer's events as the page got them, so a drag the browser
// took away to scroll the page shows as cancelled.
//
// The page is any built page with a drag's board on it. apps/sketches/drag-frames is one made for this: its
// address says which figure it holds and how many copies. From apps/sketches, `bun run sketch build drag-frames`
// writes drag-frames/dist/index.html.
//
//   bun bench/frames.ts <page.html> --list                  the boards on the page and the parts that drag
//   bun bench/frames.ts <page.html> --drag <board>,<part>,<dx>,<dy>   drag a part that far, in pixels
//       --hash ptr-feeds     the page's address after its #
//       --runs 5             drags timed, the page loaded afresh for each; a number reported is the runs' median
//       --rate 4             how many times slower the CPU runs
//       --pointer mouse      a mouse on a desktop's screen, in place of a finger on a phone's
//       --check              exits 1 when a drag is cancelled, or when one frame in twenty works past the budget
//
// It exits 2 when a run can't be made, as when Chrome stops answering: a number from that run would mean nothing.
//       --json out.json      every run, as JSON
//       --profile out.cpuprofile   the first run's CPU profile, which Chrome's DevTools opens, and its heaviest
//                                  functions printed; build the page unminified to read their names
//
// Chrome is the one at CHROME, or the Mac's own. It runs with no window, which draws at sixty frames a second.
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Config, Console, Effect, FileSystem, Option, Path, Runtime, Schema, Stream } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

/** The longest a frame's work may take, in milliseconds: MAP.md's budget. */
const BUDGET = 16
/** A screen's frame at sixty a second, in milliseconds. */
const FRAME = 1000 / 60
/**
 * The longest Chrome may take to answer, in milliseconds. A page that has stopped drawing frames takes no pointer's
 * event either, and a run that waited for it would wait for good.
 */
const PATIENCE = 30_000

const DEFAULT_CHROME = process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome"

/** Moves sent while the part is held, sixty a second. */
const MOVES = 90
/** How long after the release the drop's motion is watched, in milliseconds: a drop takes 200. */
const DROP = 320

// ------------------------------------------------------------------------------------------- the protocol

type Params = Readonly<Record<string, unknown>>
type Handler = (params: Params) => void
type Client = Readonly<{
  /** Sends a command and gives its result, which the caller reads the fields it knows from. */
  send: <Result = Params>(method: string, params?: Params, session?: string) => Promise<Result>
  on: (method: string, handler: Handler) => void
  close: () => void
}>

type Reply = Readonly<{ id?: number; method?: string; params?: Params; result?: unknown; error?: Readonly<{ message: string }> }>

/** A promise's value, or a failure that names what was waited for once Chrome has taken too long. */
const within = <Value>(promise: Promise<Value>, what: string): Promise<Value> =>
  new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(new Error(`Chrome gave no answer to ${what} in ${PATIENCE / 1000} s`)), PATIENCE)
    promise.then(
      (value) => {
        clearTimeout(timer)
        ok(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        fail(error instanceof Error ? error : new Error(String(error)))
      }
    )
  })

const connect = (url: string): Promise<Client> =>
  new Promise((ok, fail) => {
    const socket = new WebSocket(url)
    let last = 0
    const waiting = new Map<number, Readonly<{ ok: (value: unknown) => void; fail: (error: Error) => void; method: string }>>()
    const handlers = new Map<string, Array<Handler>>()
    socket.onerror = () => fail(new Error(`no connection to ${url}`))
    socket.onmessage = (event) => {
      const message: Reply = JSON.parse(String(event.data))
      if (message.id === undefined) {
        for (const handler of handlers.get(message.method ?? "") ?? []) handler(message.params ?? {})
        return
      }
      const waiter = waiting.get(message.id)
      waiting.delete(message.id)
      if (waiter === undefined) return
      if (message.error === undefined) waiter.ok(message.result)
      else waiter.fail(new Error(`${waiter.method}: ${message.error.message}`))
    }
    socket.onopen = () =>
      ok({
        send: <Result>(method: string, params: Params = {}, session?: string) =>
          within(
            new Promise<Result>((sent, failed) => {
              last += 1
              waiting.set(last, { ok: (value) => sent(value as Result), fail: failed, method })
              socket.send(JSON.stringify({ id: last, method, params, ...(session === undefined ? {} : { sessionId: session }) }))
            }),
            method
          ),
        on: (method, handler) => {
          handlers.set(method, [...(handlers.get(method) ?? []), handler])
        },
        close: () => socket.close()
      })
  })

const sleep = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms))

/** Chrome with no window, scoped to the caller so it stops and its temp profile is removed on scope exit. */
const launch = Effect.fnUntraced(function*(chrome: string) {
  const [fs, spawner] = yield* Effect.zip(FileSystem.FileSystem, ChildProcessSpawner.ChildProcessSpawner)
  const profile = yield* fs.makeTempDirectoryScoped({ prefix: "frames-" })
  const handle = yield* spawner.spawn(ChildProcess.make(
    chrome,
    ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--hide-scrollbars", "--mute-audio", "about:blank"],
    { stdout: "ignore" }
  ))
  let said = ""
  const url = yield* handle.stderr.pipe(
    Stream.decodeText(),
    Stream.map((chunk) => {
      said += chunk
      return /DevTools listening on (ws:\/\/\S+)/.exec(said)?.[1]
    }),
    Stream.filter((found): found is string => found !== undefined),
    Stream.runHead
  )
  if (Option.isNone(url)) return yield* Effect.fail(new Error(`Chrome ended before it listened:\n${said}`))
  return url.value
})

// ------------------------------------------------------------------------------------------- the page

type Evaluated = Readonly<{ result: Readonly<{ value?: unknown }>; exceptionDetails?: Readonly<{ text: string; exception?: Readonly<{ description?: string }> }> }>

/** Runs an expression on the page and gives what it returns. */
const evaluate = async <Value>(client: Client, session: string, expression: string): Promise<Value> => {
  const answer = await client.send<Evaluated>("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, session)
  if (answer.exceptionDetails !== undefined) throw new Error(`on the page: ${answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text}`)
  return answer.result.value as Value
}

type Listed = Readonly<{ board: string; marks: number; elements: number; parts: ReadonlyArray<Readonly<{ part: string; width: number; height: number }>> }>

const LIST = `[...document.querySelectorAll("figure.ed-board")].map((board) => ({
  board: board.id,
  marks: board.querySelectorAll("[data-mark]").length,
  elements: board.querySelectorAll("*").length,
  parts: [...board.querySelectorAll("[data-drag][data-mark]")].map((part) => {
    const box = part.getBoundingClientRect()
    return { part: part.getAttribute("data-mark"), width: Math.round(box.width), height: Math.round(box.height) }
  })
}))`

type Box = Readonly<{ x: number; y: number; width: number; height: number }>

/** Puts a part in the middle of the screen and gives where it is. */
const place = (board: string, part: string): string => `(async () => {
  const part = document.getElementById(${JSON.stringify(board)})?.querySelector('[data-drag][data-mark=${JSON.stringify(part)}]')
  if (part === null || part === undefined) return null
  part.scrollIntoView({ block: "center", inline: "center", behavior: "instant" })
  await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
  const box = part.getBoundingClientRect()
  return { x: box.x, y: box.y, width: box.width, height: box.height }
})()`

/**
 * Starts writing down each frame's time, as the page's clock has it, and counting the pointer's events as the
 * page gets them and how far the page scrolls.
 */
const WATCH = `(() => {
  window.__frames = []
  const tick = (time) => {
    window.__frames.push(time)
    window.__watch = requestAnimationFrame(tick)
  }
  window.__watch = requestAnimationFrame(tick)
  window.__seen = { pointerdown: 0, pointermove: 0, pointerup: 0, pointercancel: 0, scrolled: 0 }
  const from = window.scrollY
  for (const name of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) document.addEventListener(name, () => { window.__seen[name] += 1 }, true)
  document.addEventListener("scroll", () => { window.__seen.scrolled = Math.round(window.scrollY - from) }, true)
})()`

const UNWATCH = `(() => {
  cancelAnimationFrame(window.__watch)
  return { frames: window.__frames, seen: window.__seen }
})()`

type Seen = Readonly<{ pointerdown: number; pointermove: number; pointerup: number; pointercancel: number; scrolled: number }>

const mark = (name: string): string => `performance.mark(${JSON.stringify(name)}).startTime`

/** What the board's live region said last: that the part was dropped, or put back. */
const said = (board: string): string => `document.getElementById(${JSON.stringify(board)})?.querySelector("[aria-live]")?.textContent ?? ""`

// ------------------------------------------------------------------------------------------- the pointer

type Pointer = Readonly<{
  over: (x: number, y: number) => Promise<unknown>
  press: (x: number, y: number) => Promise<unknown>
  move: (x: number, y: number) => Promise<unknown>
  release: (x: number, y: number) => Promise<unknown>
}>

const pointerOf = (client: Client, session: string, isPhone: boolean): Pointer =>
  isPhone
    ? {
        over: () => Promise.resolve(),
        press: (x, y) => client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] }, session),
        move: (x, y) => client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y, id: 1 }] }, session),
        release: () => client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, session)
      }
    : {
        over: (x, y) => client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, pointerType: "mouse" }, session),
        press: (x, y) => client.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1, pointerType: "mouse" }, session),
        move: (x, y) => client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left", buttons: 1, pointerType: "mouse" }, session),
        release: (x, y) => client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1, pointerType: "mouse" }, session)
      }

/** How far along its path the pointer is at a share of the held time: out, half way back, and out again. */
const along = (share: number): number => (share < 0.5 ? share * 2 : share < 0.75 ? 1 - (share - 0.5) * 2 : 0.5 + (share - 0.75) * 2)

// ------------------------------------------------------------------------------------------- the trace

type TraceEvent = Readonly<{ name: string; cat: string; ph: string; ts: number; dur?: number; pid: number; tid: number }>

const CATEGORIES = ["devtools.timeline", "disabled-by-default-devtools.timeline", "blink.user_timing"]

const traced = async (client: Client, run: () => Promise<void>): Promise<ReadonlyArray<TraceEvent>> => {
  const events: Array<TraceEvent> = []
  let isCollecting = true
  client.on("Tracing.dataCollected", (params) => {
    if (isCollecting) events.push(...(params["value"] as ReadonlyArray<TraceEvent>))
  })
  const complete = new Promise<void>((ok) => client.on("Tracing.tracingComplete", () => ok()))
  await client.send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { recordMode: "recordUntilFull", includedCategories: CATEGORIES } })
  await run()
  await client.send("Tracing.end")
  await within(complete, "the trace's end")
  isCollecting = false
  return events
}

const quantile = (values: ReadonlyArray<number>, share: number): number => {
  if (values.length === 0) return Number.NaN
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? Number.NaN
}

const round = (value: number): number => Math.round(value * 10) / 10

type Span = Readonly<{
  /** Frames the page drew in the span. */
  frames: number
  /** Frames that came more than a frame and a half after the one before: a frame the screen missed. */
  late: number
  /** How long the main thread worked from one frame to the next, in milliseconds: the middle one, the one nineteen in twenty are under, and the longest. */
  work: number
  work95: number
  workMost: number
}>

type Task = readonly [start: number, end: number]

/** What a span of the trace cost: its frames, from the page's clock, and the main thread's tasks under them. */
const spanOf = (frames: ReadonlyArray<number>, tasks: ReadonlyArray<Task>, from: number, to: number): Span => {
  const inside = frames.filter((time) => time >= from && time <= to)
  const gaps: Array<number> = []
  const work: Array<number> = []
  for (let index = 1; index < inside.length; index += 1) {
    const start = inside[index - 1] ?? 0
    const end = inside[index] ?? 0
    gaps.push(end - start)
    let busy = 0
    for (const [taskStart, taskEnd] of tasks) {
      const overlap = Math.min(end, taskEnd) - Math.max(start, taskStart)
      if (overlap > 0) busy += overlap
    }
    work.push(busy)
  }
  return {
    frames: inside.length,
    late: gaps.filter((gap) => gap > FRAME * 1.5).length,
    work: round(quantile(work, 0.5)),
    work95: round(quantile(work, 0.95)),
    workMost: round(Math.max(0, ...work))
  }
}

type Run = Readonly<{
  /** What the board said when the part was let go. */
  said: string
  seen: Seen
  /** The longest task in the quarter second after the press, in milliseconds: the drag's start. */
  start: number
  held: Span
  drop: Span
}>

// ------------------------------------------------------------------------------------------- a CPU profile

type ProfileNode = Readonly<{ id: number; callFrame: Readonly<{ functionName: string; lineNumber: number }>; children?: ReadonlyArray<number> }>
type Profile = Readonly<{ nodes: ReadonlyArray<ProfileNode>; samples: ReadonlyArray<number>; timeDeltas: ReadonlyArray<number> }>

/** A profile's heaviest functions: the time in each and in what it calls, as a share of the script time sampled. */
const heaviest = (profile: Profile, top: number): ReadonlyArray<string> => {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]))
  const parent = new Map(profile.nodes.flatMap((node) => (node.children ?? []).map((child) => [child, node.id] as const)))
  const nameOf = (node: ProfileNode): string => `${node.callFrame.functionName === "" ? "(anonymous)" : node.callFrame.functionName}:${node.callFrame.lineNumber + 1}`
  const under = new Map<string, number>()
  let total = 0
  profile.samples.forEach((sample, index) => {
    const leaf = nodes.get(sample)
    if (leaf === undefined || /^\((idle|program)\)/.test(nameOf(leaf))) return
    const ms = (profile.timeDeltas[index] ?? 0) / 1000
    total += ms
    const seen = new Set<string>()
    for (let at: number | undefined = sample; at !== undefined; at = parent.get(at)) {
      const node = nodes.get(at)
      if (node !== undefined) seen.add(nameOf(node))
    }
    for (const name of seen) under.set(name, (under.get(name) ?? 0) + ms)
  })
  return [...under]
    .filter(([name]) => !name.startsWith("(root)"))
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([name, ms]) => `${String(Math.round(ms)).padStart(7)} ms ${((100 * ms) / total).toFixed(1).padStart(5)}%  ${name}`)
}

// ------------------------------------------------------------------------------------------- a drag

type Drag = Readonly<{ board: string; part: string; dx: number; dy: number }>

const dragOnce = async (client: Client, session: string, drag: Drag, isPhone: boolean, captureProfile: boolean): Promise<Readonly<{ run: Run; profile?: Profile | undefined }>> => {
  const pointer = pointerOf(client, session, isPhone)
  const box = await evaluate<Box | null>(client, session, place(drag.board, drag.part))
  if (box === null) throw new Error(`no part ${drag.part} that drags on board ${drag.board}`)
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  // A mouse over a part has its press prepared, and the page is at rest before the press either way.
  await pointer.over(from.x, from.y)
  await sleep(600)
  if (captureProfile) {
    await client.send("Profiler.enable", {}, session)
    await client.send("Profiler.setSamplingInterval", { interval: 250 }, session)
    await client.send("Profiler.start", {}, session)
  }
  let pressed = 0
  let released = 0
  let watched: Readonly<{ frames: ReadonlyArray<number>; seen: Seen }> = { frames: [], seen: { pointerdown: 0, pointermove: 0, pointerup: 0, pointercancel: 0, scrolled: 0 } }
  const events = await traced(client, async () => {
    await evaluate(client, session, WATCH)
    await sleep(200)
    pressed = await evaluate<number>(client, session, mark("frames:press"))
    const sent: Array<Promise<unknown>> = [pointer.press(from.x, from.y)]
    const began = performance.now()
    for (let index = 1; index <= MOVES; index += 1) {
      const wait = began + index * FRAME - performance.now()
      if (wait > 0) await sleep(wait)
      const share = along(index / MOVES)
      sent.push(pointer.move(from.x + drag.dx * share, from.y + drag.dy * share))
    }
    // Every move is in before the release, as a finger's are.
    await Promise.all(sent)
    released = await evaluate<number>(client, session, mark("frames:release"))
    await pointer.release(from.x + drag.dx, from.y + drag.dy)
    await sleep(DROP + 400)
    watched = await evaluate(client, session, UNWATCH)
  })
  const profile = captureProfile ? (await client.send<Readonly<{ profile: Profile }>>("Profiler.stop", {}, session)).profile : undefined
  const press = events.find((event) => event.name === "frames:press" && event.cat.includes("blink.user_timing"))
  if (press === undefined) throw new Error("the trace has no mark for the press")
  // The page's clock in the trace's: the mark's event has both.
  const offset = press.ts / 1000 - pressed
  const tasks = events
    .filter((event) => event.pid === press.pid && event.tid === press.tid && event.ph === "X" && event.name === "RunTask")
    .map((event): Task => [event.ts / 1000 - offset, (event.ts + (event.dur ?? 0)) / 1000 - offset])
  if (tasks.length === 0) throw new Error("the trace has no tasks of the page's main thread")
  const start = tasks.filter(([at]) => at >= pressed && at <= pressed + 250).reduce((most, [at, end]) => Math.max(most, end - at), 0)
  return {
    run: {
      said: await evaluate<string>(client, session, said(drag.board)),
      seen: watched.seen,
      start: round(start),
      // The press's own frames are the start, so the held span begins after them.
      held: spanOf(watched.frames, tasks, pressed + 250, released),
      drop: spanOf(watched.frames, tasks, released, released + DROP)
    },
    profile
  }
}

// ------------------------------------------------------------------------------------------- main

const middle = (values: ReadonlyArray<number>): number => quantile(values, 0.5)

class FramesMissed extends Schema.TaggedError<FramesMissed>()("FramesMissed", {}) {
  override readonly [Runtime.errorExitCode] = 1
  override readonly [Runtime.errorReported] = false
}

class FramesNoRun extends Schema.TaggedError<FramesNoRun>()("FramesNoRun", {}) {
  override readonly [Runtime.errorExitCode] = 2
  override readonly [Runtime.errorReported] = false
}

const command = Command.make(
  "frames",
  {
    page: Argument.String("page"),
    list: Flag.Boolean("list").pipe(Flag.withDefault(false)),
    drag: Flag.String("drag").pipe(Flag.atLeast(0)),
    hash: Flag.String("hash").pipe(Flag.withDefault("")),
    runs: Flag.Int("runs").pipe(Flag.withDefault(5)),
    rate: Flag.Finite("rate").pipe(Flag.withDefault(4)),
    pointer: Flag.Literals("pointer", ["touch", "mouse"]).pipe(Flag.withDefault("touch")),
    check: Flag.Boolean("check").pipe(Flag.withDefault(false)),
    json: Flag.String("json").pipe(Flag.withDefault("")),
    profile: Flag.String("profile").pipe(Flag.withDefault(""))
  },
  Effect.fnUntraced(function*({ page, list, drag: rawDrags, hash, runs: runCount, rate, pointer, check, json: out, profile: profileTo }) {
    const [fs, path, chromeBin] = yield* Effect.all([
      FileSystem.FileSystem,
      Path.Path,
      Config.String("CHROME").pipe(Config.withDefault(DEFAULT_CHROME))
    ])
    const isPhone = pointer === "touch"
    let isMissed = false
    const ran = yield* Effect.result(Effect.scoped(Effect.gen(function*() {
      const url = yield* launch(chromeBin)
      const client = yield* Effect.acquireRelease(
        Effect.tryPromise({ try: () => connect(url), catch: (error) => (error instanceof Error ? error : new Error(String(error))) }),
        (open) => Effect.sync(() => open.close())
      )
      const cdp = <A>(run: () => Promise<A>) =>
        Effect.tryPromise({ try: run, catch: (error) => (error instanceof Error ? error : new Error(String(error))) })
      const { targetId } = yield* cdp(() => client.send<Readonly<{ targetId: string }>>("Target.createTarget", { url: "about:blank" }))
      const { sessionId: session } = yield* cdp(() => client.send<Readonly<{ sessionId: string }>>("Target.attachToTarget", { targetId, flatten: true }))
      yield* cdp(() => client.send("Page.enable", {}, session))
      yield* cdp(() => client.send("Emulation.setDeviceMetricsOverride", isPhone ? { width: 390, height: 844, deviceScaleFactor: 3, mobile: true } : { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, session))
      if (isPhone) yield* cdp(() => client.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 }, session))
      const loaded = new Promise<void>((ok) => client.on("Page.loadEventFired", () => ok()))
      yield* cdp(() => client.send("Page.navigate", { url: `file://${path.resolve(page)}${hash === "" ? "" : `#${hash}`}` }, session))
      yield* cdp(() => within(loaded, "the page's load"))
      yield* cdp(() => evaluate(client, session, "document.fonts.ready.then(() => true)"))
      // A board marks itself as moving 300 ms after the fonts are in.
      yield* cdp(() => sleep(1200))
      if (list) {
        const listed = yield* cdp(() => evaluate<ReadonlyArray<Listed>>(client, session, LIST))
        for (const board of listed) {
          yield* Console.log(`${board.board}: ${board.marks} marks, ${board.elements} elements; drags ${board.parts.map((part) => `${part.part} ${part.width}x${part.height}`).join(", ")}`)
        }
        return
      }
      // The same sum timed before and after the CPU is slowed says how much slower the page really runs.
      const SUM = "(() => { const from = performance.now(); let sum = 0; for (let index = 0; index < 3e7; index += 1) sum += Math.sqrt(index); return performance.now() - from })()"
      yield* cdp(() => evaluate(client, session, SUM))
      const fast = yield* cdp(() => evaluate<number>(client, session, SUM))
      yield* cdp(() => client.send("Emulation.setCPUThrottlingRate", { rate }, session))
      const slow = yield* cdp(() => evaluate<number>(client, session, SUM))
      yield* Console.log(`${isPhone ? "a phone's screen and touch" : "a desktop's screen and a mouse"}, the CPU slowed ${rate} times: a sum that took ${round(fast)} ms takes ${round(slow)}`)
      const drags = rawDrags.map((text): Drag => {
        const [board = "", part = "", dx = "0", dy = "0"] = text.split(",")
        return { board, part, dx: Number(dx), dy: Number(dy) }
      })
      const report: Array<Readonly<{ drag: Drag; runs: ReadonlyArray<Run> }>> = []
      for (const drag of drags) {
        const runs: Array<Run> = []
        for (let index = 0; index < runCount; index++) {
          const { run, profile } = yield* cdp(() => dragOnce(client, session, drag, isPhone, index === 0 && profileTo !== ""))
          if (profile !== undefined) {
            yield* fs.writeFileString(profileTo, JSON.stringify(profile))
            yield* Console.log(`the heaviest functions, by the time in each and in what it calls:\n${heaviest(profile, 25).join("\n")}`)
          }
          runs.push(run)
          // The page as it was, so each run drags the same state.
          yield* cdp(() => client.send("Page.reload", {}, session))
          yield* cdp(() => sleep(1800))
        }
        report.push({ drag, runs })
        const isHeld = runs.every((run) => run.seen.pointercancel === 0 && run.seen.pointerup === 1)
        const span = (pick: (run: Run) => Span): string => {
          const spans = runs.map(pick)
          const work95 = middle(spans.map((each) => each.work95))
          if (work95 > BUDGET) isMissed = true
          return `${middle(spans.map((each) => each.work))} ms a frame, ${work95} for one in twenty, ${middle(spans.map((each) => each.workMost))} at most; ${middle(spans.map((each) => each.late))} of ${middle(spans.map((each) => each.frames))} frames late`
        }
        if (!isHeld) isMissed = true
        const last = runs[runs.length - 1]
        yield* Console.log(
          `${drag.board} ${drag.part}: ${isHeld ? "held" : `CANCELLED, the page scrolled ${last?.seen.scrolled ?? 0} px`}, and the board said "${last?.said ?? ""}"\n` +
            `  start  ${middle(runs.map((run) => run.start))} ms\n` +
            `  held   ${span((run) => run.held)}\n` +
            `  drop   ${span((run) => run.drop)}`
        )
      }
      if (out !== "") yield* fs.writeFileString(out, JSON.stringify({ page, hash, rate, pointer, slowed: round(slow / fast), report }, null, 1))
    })))
    if (ran._tag === "Failure") {
      const error = ran.failure
      yield* Console.error(`no run: ${error instanceof Error ? error.message : String(error)}`)
      return yield* FramesNoRun.make()
    }
    if (check && isMissed) {
      yield* Console.error(`a drag was cancelled, or one frame in twenty worked past ${BUDGET} ms`)
      return yield* FramesMissed.make()
    }
  })
)

Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
