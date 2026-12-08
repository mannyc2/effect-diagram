/**
 * The code an example shows (`examples/code`) runs here, and does what the example's story says: each example with
 * code has its check below, and the sheet shows that file whole.
 */
import * as Data from "effect-diagram/Data"
import * as Diagram from "effect-diagram/Diagram"
import * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Model as QuadrantModel, QuadrantChart } from "effect-diagram/types/quadrant"
import { Model as XyModel, XyChart } from "effect-diagram/types/xychart"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import * as describeAll from "../examples/code/a11y-describe-all.ts"
import * as keyboardBoard from "../examples/code/a11y-keyboard-board.ts"
import * as contrastDark from "../examples/code/check-contrast-dark.ts"
import * as everyCode from "../examples/code/check-every-problem-code.ts"
import * as ganttCheck from "../examples/code/check-gantt-missing-dependency.ts"
import * as limits from "../examples/code/check-limits.ts"
import * as overlapping from "../examples/code/check-overlapping-words.ts"
import * as ci from "../examples/code/cli-check-in-ci.ts"
import * as cliDescribe from "../examples/code/cli-describe.ts"
import * as review from "../examples/code/cli-diff-review.ts"
import * as cliFix from "../examples/code/cli-fix-yaml.ts"
import * as schemaFor from "../examples/code/cli-schema-for-agents.ts"
import * as cliTypes from "../examples/code/cli-types-marks-look.ts"
import { Grid } from "../examples/code/custom-grid.ts"
import * as periodic from "../examples/code/custom-periodic-table.ts"
import { RouteNetwork } from "../examples/code/custom-route-strip.ts"
import * as dragChoices from "../examples/code/drag-choices-sheet.ts"
import * as reconnect from "../examples/code/drag-flowchart-reconnect.ts"
import * as kanbanDrag from "../examples/code/drag-kanban-cards.ts"
import * as keyboard from "../examples/code/drag-keyboard-only.ts"
import * as quadrantGuess from "../examples/code/drag-quadrant-guess.ts"
import * as xychartGuess from "../examples/code/drag-xychart-draw-guess.ts"
import * as boardComponent from "../examples/code/effect-board-component.ts"
import * as spansOf from "../examples/code/effect-devtools-spans.ts"
import * as layers from "../examples/code/effect-layers-fonts.ts"
import * as renderRepo from "../examples/code/effect-render-repo.ts"
import * as schemaProblems from "../examples/code/effect-schema-problems.ts"
import * as quakes from "../examples/code/effect-stream-earthquakes.ts"
import * as csvFlows from "../examples/code/format-csv-flows.ts"
import * as csvSeries from "../examples/code/format-csv-series.ts"
import * as five from "../examples/code/format-five-languages.ts"
import * as lazy from "../examples/code/format-lazy-grammars.ts"
import * as fenced from "../examples/code/format-markdown-readme.ts"
import * as roundtrip from "../examples/code/format-mermaid-roundtrip.ts"
import * as ownArrows from "../examples/code/format-own-arrows.ts"
import * as genui from "../examples/code/genui-answers.ts"
import * as ghost from "../examples/code/genui-ghost-diagram.ts"
import * as pageEdit from "../examples/code/genui-page-edit.ts"
import * as paste from "../examples/code/genui-paste-text.ts"
import * as nearEdits from "../examples/code/layout-near-edits.ts"
import * as cards from "../examples/code/layout-page-cards.ts"
import * as zoomLarge from "../examples/code/layout-zoom-large.ts"
import * as govuk from "../examples/code/look-govuk-colours.ts"
import * as lightDark from "../examples/code/look-light-dark-system.ts"
import * as oneLook from "../examples/code/look-one-theme-all-types.ts"
import * as uswds from "../examples/code/look-uswds-tokens.ts"
import * as agentFix from "../examples/code/mcp-agent-fix.ts"
import * as choices from "../examples/code/mcp-choices.ts"
import * as mcpConfig from "../examples/code/mcp-client-config.ts"
import * as lookPng from "../examples/code/mcp-look-png.ts"
import * as schemaWrite from "../examples/code/mcp-schema-write.ts"
import * as morph from "../examples/code/morph-bars-pie-donut.ts"
import * as toLanes from "../examples/code/morph-flowchart-to-swimlane.ts"
import * as ceremoniesMorph from "../examples/code/morph-sequence-ceremonies.ts"
import * as edit from "../examples/code/motion-edit-plays.ts"
import * as reduced from "../examples/code/motion-reduced.ts"
import * as scrollScore from "../examples/code/motion-scroll-score.ts"
import * as streaming from "../examples/code/motion-streaming-model.ts"
import * as video from "../examples/code/motion-video-frames.ts"
import * as bytesPer from "../examples/code/perf-bytes-per-import.ts"
import * as longSequence from "../examples/code/perf-large-sequence.ts"
import * as layoutLive from "../examples/code/perf-layout-budgets.ts"
import * as pngCli from "../examples/code/png-cli-draw.ts"
import * as semverCheck from "../examples/code/railroad-semver.ts"
import * as uriZoom from "../examples/code/railroad-uri-abnf.ts"
import * as room from "../examples/code/room-phone-desktop.ts"
import * as dragStates from "../examples/code/testing-drag-states.ts"
import * as asTest from "../examples/code/testing-every-example.ts"
import * as transcript from "../examples/code/testing-mcp-transcript.ts"
import * as bounds from "../examples/code/testing-picture-bounds.ts"
import * as propertyModels from "../examples/code/testing-property-models.ts"
import * as testFont from "../examples/code/testing-testfont.ts"
import * as downloads from "../examples/code/xychart-effect-downloads.ts"
import catalog from "../src/catalog.json" with { type: "json" }
import * as Document from "../src/character/Document.ts"
import { alsoAs, alsoOf, at, drawAlso, prepareExample } from "../src/draw.ts"
import type { Example } from "../src/Example.ts"
import { appDir, data, examples, read } from "../src/files.ts"
import * as CurveGuess from "../src/islands/CurveGuess.ts"
import * as Guess from "../src/islands/Guess.ts"
import * as Timing from "../src/islands/Timing.ts"
import { codecs, keys } from "../src/types.ts"

const all = await examples()
const byId = (id: string): Example => {
  const e = all.find((x) => x.id === id)
  if (e === undefined) throw new Error(`no example ${id}`)
  return e
}

/** Runs `f` in a folder of its own, removed after by the exact path it was made at. */
const inFolder = <A>(f: (dir: string) => A): A => {
  const dir = mkdtempSync(join(tmpdir(), "docs-example-"))
  try {
    return f(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The catalog group a row is in. */
const catalogGroup = (id: string): string | undefined => catalog.find((r) => r.id === id)?.group

/** A recorded session's turns, as examples/data holds them. */
const recorded = (file: string): unknown => JSON.parse(data(file).text).turns

const checks: Readonly<Record<string, () => void | Promise<void>>> = {
  "a11y-keyboard-board": async () => {
    // Every key is said: the arrows pin the parts they reach, Enter holds, Escape puts back, + and 0 zoom.
    const said = await Effect.runPromise(keyboardBoard.session)
    expect(said.map(([key]) => key)).toEqual([...keyboardBoard.keys])
    // At 390 px the walk goes from step 1 to its "no" answer, which Enter picks up and Escape puts back.
    expect(said[1]?.[1]).toBe("No need to apply, pinned.")
    expect(said[2]?.[1]).toMatch(/^Holding No need to apply\./)
    expect(said[3]?.[1]).toBe("No need to apply put back.")
    for (const [key, words] of said) expect(words, key).not.toBe("")
    // + zooms in a quarter about the middle and 0 resets, and the live region says each.
    expect(said[6]?.[2]).toMatch(/^1\.25 /)
    expect(said[6]?.[1]).toBe("Zoomed to 125%.")
    expect(said[7]).toEqual(["0", "Zoomed to 100%.", "1 0 0"])
  },
  "perf-layout-budgets": async () => {
    // The island carries the gate's three graphs and limits; the code it runs places every node and times each one.
    const e = byId("perf-layout-budgets")
    const props = Timing.propsOf(e)
    expect(props.rows.map((r) => [r.nodes, r.limitMs])).toEqual([[20, 0.5], [50, 1], [200, 5]])
    for (const r of props.rows) {
      const graph = r.graph as layoutLive.Graph
      expect(layoutLive.layOut(graph).x.length, `${r.nodes}`).toBe(r.nodes)
      expect(layoutLive.medianMs(graph, 3), `${r.nodes}`).toBeGreaterThan(0)
    }
    // Served, the table's browser column is empty until a reader presses the button.
    const served = await Effect.runPromise(Timing.render("timing", e))
    expect(served.html).toContain("Time it in this browser")
  },
  "perf-large-sequence": () => {
    // All 300 messages drawn, narrow and wide, and no word shrinks: the drawing grows down instead.
    for (const width of [390, 1440]) {
      const d = longSequence.drawnAt(width)
      expect(d.steps, `${width}`).toBe(longSequence.count)
      expect(d.smallestText, `${width}`).toBeGreaterThanOrEqual(14)
      expect(d.height, `${width}`).toBeGreaterThan(width)
      expect(d.problems.filter((p) => p.severity !== "info"), `${width}`).toEqual([])
    }
  },
  "layout-near-edits": () => {
    // Drawn from the drawing before, the nodes an edit leaves alone move less at 1440 px; at 390 px the rail ignores
    // the last scene, so both ways place them the same.
    const [wide, narrow] = [nearEdits.moves(nearEdits.wide), nearEdits.moves(nearEdits.narrow)]
    expect([1, 2, 3, 4, 5].map((k) => nearEdits.untouched(k).length)).toEqual([11, 12, 13, 14, 14])
    expect(wide.near.median).toBeLessThan(wide.fresh.median / 10)
    expect(wide.near.largest).toBeLessThan(wide.fresh.largest)
    expect(narrow.near).toEqual(narrow.fresh)
    // The story says these figures, to a tenth of a pixel.
    const e = byId("layout-near-edits")
    const figures = [wide.near.median, wide.near.largest, wide.fresh.median, wide.fresh.largest, narrow.near.largest]
    for (const n of [...figures, narrow.near.median]) expect(e.story).toContain(`${n.toFixed(1)} px`)
    // The sheet draws the same chain: each edit near the one before it, and fresh.
    const sheet = drawAlso(e, prepareExample(e)).map((a) => (a.drawing._tag === "at" ? a.drawing.scene : undefined))
    expect(sheet).toEqual(nearEdits.wide.near.slice(1).flatMap((near, i) => [near, nearEdits.wide.fresh[i + 1]]))
    // The first edit plays from the drawing before it to its own.
    expect(nearEdits.played.at(0)).toEqual(nearEdits.wide.near[0])
    expect(nearEdits.played.at(nearEdits.played.duration)).toEqual(nearEdits.wide.near[1])
  },
  "layout-zoom-large": async () => {
    // + twice is 1.25 squared; the wheel zooms on about the pointer; 0 resets. No zoom and no pin lays out again.
    const steps = await Effect.runPromise(zoomLarge.session)
    const scale = (s: zoomLarge.Step | undefined) => Number(s?.zoom.split(" ")[0])
    expect(steps.map(scale)).toEqual([1, 1.25, 1.56, expect.any(Number), expect.any(Number), 1])
    expect(scale(steps[3])).toBeGreaterThan(scale(steps[2]))
    expect(steps[4]?.said).toMatch(/, pinned\.$/)
    for (const s of steps) expect(s.draws, s.did).toBe(0)
  },
  "look-govuk-colours": () => {
    // Every promised pair passes; both models draw in the look; the sheet paints with GOV.UK's black and blue.
    expect(govuk.audit).toEqual([])
    for (const d of govuk.two) expect(d.problems.filter((p) => p.severity !== "info"), d.type).toEqual([])
    const scene = at(prepareExample(byId("look-govuk-colours")), 1440).scene
    expect(scene.palette["text"]?.light).toBe("#0b0c0c")
  },
  "layout-page-cards": async () => {
    // The node holds the card the page measured; the nodes after it move to clear it, and nothing overlaps.
    const { after, before } = await Effect.runPromise(cards.session)
    const box = cards.boxOf(after, cards.card.part)
    expect(box?.width).toBeGreaterThanOrEqual(cards.card.width - 0.01)
    expect(box?.height).toBeGreaterThanOrEqual(cards.card.height - 0.01)
    expect(cards.boxOf(after, "nodes/svg")?.x).toBeGreaterThan(cards.boxOf(before, "nodes/svg")?.x ?? Infinity)
    expect(Scene.lint(after)).toEqual([])
  },
  "genui-recorded-tour": async () => {
    // One drawing per chunk, the same every replay; parts only arrive, and only the last has nothing left unread.
    const run = () => Effect.runPromise(genui.replay(Flowchart, genui.recordings.tour.chunks))
    const once = await run()
    expect(once).toHaveLength(genui.recordings.tour.chunks.length)
    expect(await run()).toEqual(once)
    const nodes = once.map((d) => Scene.parts(d!.scene).filter((p) => p.part.startsWith("nodes/")).length)
    expect(nodes).toEqual([...nodes].sort((a, b) => a - b))
    expect(once.map((d) => d!.problems.some((p) => p.code === "omitted"))).toEqual(
      once.map((_, i) => i < once.length - 1)
    )
  },
  "genui-paste-text": () => {
    // The first answer's one problem goes back with its fix; the second answer checks clean.
    expect(paste.sentBack.map((p) => [p.code, p.at])).toEqual([["dangling-ref", "/transitions/FINWAIT_2->TIMEWAIT/to"]])
    expect(paste.sentBack[0]?.fix?.[0]).toMatchObject({ op: "replace", value: "TIME_WAIT" })
    expect(paste.after).toEqual([])
  },
  "genui-stress": async () => {
    // Every prefix draws; the whole answer ends with salvage's three problems, each at its pointer.
    const drawn = await Effect.runPromise(genui.replay(Flowchart, genui.recordings.stress.chunks))
    expect(drawn.every((d) => d !== undefined)).toBe(true)
    expect(drawn.at(-1)?.problems.filter((p) => p.severity !== "info").map((p) => [p.code, p.at])).toEqual([
      ["unknown-field", "/nodes/draw/lable"],
      ["duplicate-id", "/nodes/1"],
      ["dangling-ref", "/edges/write->paint/to"]
    ])
  },
  "testing-picture-bounds": () => {
    // Clean at both widths: lint finds nothing, every label is inside the room and clear of the others.
    for (const scene of bounds.scenes) {
      expect(Scene.lint(scene), String(scene.width)).toEqual([])
      expect(bounds.placed(scene).filter((r) => !r.ok)).toEqual([])
    }
    // The client's label pushed onto the server's: lint names the overlap.
    expect(bounds.pushed(bounds.scenes[0]!).map((p) => p.code)).toContain("overlap")
  },
  "testing-mcp-transcript": async () => {
    // Replayed, nothing drifts; a server that summarised differently fails at that one field.
    const now = await transcript.replay
    expect(transcript.drift(transcript.recorded, now)).toEqual([])
    const changed = now.map((t, i) => (i === 2 ? { ...t, answer: { ...(t.answer as object), summary: "?" } } : t))
    expect(transcript.drift(transcript.recorded, changed)).toEqual(["/2/answer/summary"])
  },
  "a11y-describe-all": () => {
    // Every type's one-liner describes itself in words, and the sheet shows six of them.
    const firsts = keys.map((k) => all.filter((e) => e.types[0] === k && e.level === 1)[0]).filter((e) =>
      e !== undefined
    )
    const said = describeAll.describeAll(firsts)
    expect(said.length).toBe(keys.length)
    for (const d of said) expect(d.said.length, d.type).toBeGreaterThan(20)
    expect(byId("a11y-describe-all").text.split("\n").filter((l) => l.includes("->>"))).toHaveLength(6)
  },
  "mcp-look-png": async () => {
    // The agent's two looks answer as recorded: a PNG at each room, no wider than two pixels a CSS pixel.
    const turns = await Effect.runPromise(lookPng.session)
    expect(turns).toEqual(recorded("mcp-look-png.session.json"))
    expect(turns.map((t) => (t.answer.png?.[0] ?? Infinity) / 2 <= Number(/\d+/.exec(t.agent)?.[0]))).toEqual([
      true,
      true
    ])
  },
  "perf-bytes-per-import": () => {
    // Each group heaviest first, and the treemap's leaves add up to the groups' totals.
    expect(bytesPer.modules[0]?.gzipped).toBeGreaterThanOrEqual(bytesPer.modules.at(-1)?.gzipped ?? 0)
    expect(bytesPer.types.length).toBeGreaterThan(20)
    const leaves = [...byId("perf-bytes-per-import").text.matchAll(/: ([\d.]+)$/gm)].map((m) => Number(m[1]))
    const total = [...bytesPer.modules, ...bytesPer.types].reduce((n, r) => n + r.gzipped, 0)
    expect(leaves.reduce((a, b) => a + b, 0)).toBeCloseTo(total / 1000, 0)
  },
  "xychart-effect-downloads": async () => {
    // The program reads the committed answer through HttpClient: every day decoded, the weeks summing to the days
    // they hold, the chart drawn at a phone's width with nothing to report, and the example's text that chart.
    const { a, drawn } = await Effect.runPromise(downloads.run)
    const weeks = downloads.weekly(a)
    expect([a.downloads.length, weeks.length]).toEqual([365, 52])
    expect(weeks.reduce((n, w) => n + w.total, 0)).toBe(a.downloads.slice(1).reduce((n, d) => n + d.downloads, 0))
    expect(drawn.problems.filter((p) => p.severity !== "info")).toEqual([])
    expect(byId("xychart-effect-downloads").text).toBe(downloads.text)
  },
  "effect-stream-earthquakes": async () => {
    // One drawing per quake; each transition brings in exactly the new quake's bar and takes nothing away.
    const { drawings, plays } = await Effect.runPromise(quakes.run)
    expect(drawings).toHaveLength(quakes.quakes.length)
    plays.forEach((t, i) => {
      const { came, went } = edit.changes(t.from, t.to)
      expect(came).toEqual([`rows/${quakes.quakes[i + 1]?.time.slice(11, 16)}`])
      expect(went).toEqual([])
    })
  },
  "drag-keyboard-only": async () => {
    // The keys reach the board through the view; the live region says the hold and the target, and the card moves.
    const run = await Effect.runPromise(keyboard.session)
    expect(run.said.map(([key]) => key)).toEqual([...keyboard.keys])
    expect(run.said[2]?.[1]).toBe("Holding 14-character. Arrow keys choose a place, Space drops, Escape cancels.")
    expect(run.said[3]?.[1]).toBe("Move 14-character into Merged into rewrite")
    expect([run.column, run.version]).toEqual(["merged", 1])
  },
  "drag-flowchart-reconnect": async () => {
    // To Forward the request, the no reconnects and the board edits; to Reuse, where the yes goes, the page refuses.
    const kept = await Effect.runPromise(reconnect.reconnect("edges/stale->validate", "end:to:nodes/fwd"))
    expect(kept.told).toEqual([
      {
        _tag: "Edited",
        version: 1,
        by: "user",
        patch: [{ op: "replace", path: "/edges/stale->validate/to", value: "fwd" }]
      }
    ])
    expect(kept.from.map((e) => [e.label, e.to])).toEqual([["yes", "reuse"], ["no", "fwd"]])
    const refused = await Effect.runPromise(reconnect.reconnect("edges/stale->validate", "end:to:nodes/reuse"))
    expect(refused.told.map((e) => e._tag)).toEqual(["Refused"])
    expect([refused.version, refused.from.map((e) => e.to)]).toEqual([0, ["reuse", "validate"]])
  },
  "drag-quadrant-guess": async () => {
    // Rust carried from the middle: held, its dot sits under the pointer; dropped, the guess stays where it landed and
    // Rust takes the survey's figures; a second drag of Rust is offered nothing.
    const survey = Schema.decodeUnknownSync(QuadrantModel)(JSON.parse(byId("drag-quadrant-guess").text))
    const truth = survey.points.find((p) => p.label === quadrantGuess.language)
    const played = await Effect.runPromise(
      Effect.gen(function*() {
        const s = yield* Testing.TestSession.make(QuadrantChart)(quadrantGuess.unplaced(survey), {
          animate: false,
          width: 640,
          drag: quadrantGuess.guess(survey)
        })
        const from = yield* s.at("points/Rust")
        const to = { x: from.x + 150, y: from.y - 120 }
        yield* s.drag(from, to, { release: false })
        const cur = (yield* s.state).interaction
        const held = cur._tag === "Dragging" ? cur.frame.scene.marks.find((m) => m.id === "points/Rust") : undefined
        yield* s.release(to)
        const rust = yield* s.at("points/Rust")
        yield* s.drag(rust, { x: rust.x - 100, y: rust.y + 100 })
        const told = (yield* s.events).filter((e) => e._tag === "Edited" || e._tag === "Refused")
        return { to, held: held && Scene.bounds([held]), told, state: yield* s.state }
      }).pipe(
        Effect.scoped,
        Effect.provideService(Text.TextMetrics, Text.metricsBuiltin),
        Effect.provide(TestClock.layer())
      )
    )
    const held = played.held
    expect(held).toBeDefined()
    if (held === undefined) return
    expect(Math.hypot(held.x + held.width / 2 - played.to.x, held.y + held.height / 2 - played.to.y)).toBeLessThan(1)
    const mine = played.state.model.points.find((p) => p.label === quadrantGuess.yours)
    expect([mine !== undefined && mine.x > 0.5 && mine.y > 0.5, played.state.version]).toEqual([true, 1])
    // The guess is kept in thousandths, as the quadrant's own drop is, not as the drag solved it.
    expect([mine?.x, mine?.y].every((v) => v !== undefined && Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-9)).toBe(
      true
    )
    expect(played.told).toEqual([{
      _tag: "Edited",
      version: 1,
      by: "user",
      patch: [
        { op: "add", path: "/points/-", value: { label: quadrantGuess.yours, x: mine?.x, y: mine?.y } },
        { op: "replace", path: "/points/Rust/x", value: truth?.x },
        { op: "replace", path: "/points/Rust/y", value: truth?.y }
      ]
    }])
    expect(played.state.model.points.find((p) => p.label === quadrantGuess.language)).toEqual(truth)
    // The page's board renders from the survey's chart.
    const page = await Effect.runPromise(Guess.render("board", { model: survey, width: 640, label: "guess" }))
    expect(page.html).toContain("Rust")
  },
  "morph-flowchart-to-swimlane": () => {
    // Every step and arrow is the same part in both drawings and only the lanes come in; halfway, each step lies
    // between its two places.
    const { came, kept, went } = toLanes.pairs(toLanes.from, toLanes.to)
    expect([kept.length, came, went]).toEqual([11, ["groups/maintainer", "groups/workflow"], []])
    const box = (s: Scene.Scene, id: string) => {
      const m = s.marks.find((x) => x.id === id)
      return m === undefined ? undefined : Scene.bounds([m])
    }
    const mid = toLanes.transition.at(toLanes.transition.duration / 2)
    for (const id of kept.filter((p) => p.startsWith("nodes/"))) {
      const [a, m, b] = [box(toLanes.from, id), box(mid, id), box(toLanes.to, id)]
      if (a === undefined || m === undefined || b === undefined) throw new Error(`${id} is not drawn`)
      for (const k of ["x", "y"] as const) {
        expect(m[k], id).toBeGreaterThanOrEqual(Math.min(a[k], b[k]) - 0.5)
        expect(m[k], id).toBeLessThanOrEqual(Math.max(a[k], b[k]) + 0.5)
      }
    }
    expect(toLanes.transition.at(toLanes.transition.duration)).toBe(toLanes.to)
  },
  "morph-sequence-ceremonies": () => {
    // The four parties and the six messages pair; only notes come or go.
    const { came, kept, went } = ceremoniesMorph.pairs(ceremoniesMorph.from, ceremoniesMorph.to)
    expect(kept.filter((p) => p.startsWith("participants/"))).toHaveLength(4)
    expect(kept.filter((p) => p.includes("->"))).toHaveLength(6)
    expect([...came, ...went].every((p) => /^steps\/#\d+$/.test(p))).toBe(true)
    expect(ceremoniesMorph.transition.at(ceremoniesMorph.transition.duration)).toBe(ceremoniesMorph.to)
  },
  "motion-scroll-score": async () => {
    // Scrolled from the top to the bottom, the walk's arrows grow in one after another, the camera on each step, and
    // at the bottom the camera holds the whole drawing again.
    const scenes = await Effect.runPromise(
      Stream.runCollect(scrollScore.byScroll(Stream.fromIterable([0, 0.25, 0.5, 0.75, 1])))
    )
    expect(scenes.map((s) => scrollScore.arrows.filter((a) => s.marks.some((m) => m.id === a)).length)).toEqual([
      0,
      1,
      3,
      4,
      5
    ])
    // The camera is one map on the scene; the drawing's own marks never move.
    expect(scenes.map((s) => s.camera !== undefined)).toEqual([false, true, true, true, false])
  },
  "motion-video-frames": async () => {
    // At 30 fps every frame of the score, at both sizes: the first shows no part yet, the last all of them, and the
    // last written as a PNG has the video's size.
    for (const size of video.sizes) {
      const frames = await Effect.runPromise(video.frames(size))
      expect(frames.length).toBe(Math.ceil((video.score(size).duration * 30) / 1000) + 1)
      const [first, last] = [frames[0], frames[frames.length - 1]]
      if (first === undefined || last === undefined) throw new Error("no frames")
      expect([first.marks.length, last.marks.length > 0]).toEqual([0, true])
      expect(video.sizeOf(await Effect.runPromise(video.png(last)))).toEqual([size.width, size.height])
    }
  },
  "motion-streaming-model": async () => {
    // Each chunk that completes a part gives a drawing with more parts; between two drawings every part that moves
    // passes between its two places, and the timeline ends on the last drawing.
    const scenes = await Effect.runPromise(streaming.drawings)
    const counts = scenes.map((s) => Scene.parts(s).length)
    expect(counts.length).toBeGreaterThan(2)
    expect(counts.every((n, i) => i === 0 || n > (counts[i - 1] ?? 0))).toBe(true)
    const timeline = await Effect.runPromise(streaming.played)
    const box = (s: Scene.Scene, part: string) => Scene.parts(s).find((x) => x.part === part)?.box
    let moved = 0
    for (const [i, b] of scenes.entries()) {
      const a = scenes[i - 1]
      if (a === undefined) continue
      const mid = timeline.at(400 * i - 200)
      for (const { part } of Scene.parts(b)) {
        const [from, to, now] = [box(a, part), box(b, part), box(mid, part)]
        if (from === undefined || to === undefined) continue
        if (Math.abs(from.x - to.x) <= 1 && Math.abs(from.y - to.y) <= 1) continue
        moved++
        if (now === undefined) throw new Error(`${part} is not drawn halfway`)
        for (const k of ["x", "y"] as const) {
          expect(now[k], part).toBeGreaterThanOrEqual(Math.min(from[k], to[k]) - 0.5)
          expect(now[k], part).toBeLessThanOrEqual(Math.max(from[k], to[k]) + 0.5)
        }
      }
    }
    expect(moved).toBeGreaterThan(0)
    const last = scenes[scenes.length - 1]
    expect(last && Scene.parts(timeline.at(timeline.duration))).toEqual(last && Scene.parts(last))
  },
  "format-markdown-readme": async () => {
    // Two blocks a page: the example in the line form, typed, checked and drawn in words; the JSON Schema, no diagram.
    const all = await Effect.runPromise(fenced.every)
    expect(all.map((b) => [b.page, b.fence, b.type ?? null])).toEqual([
      ["types/flowchart.md", "", "flowchart"],
      ["types/flowchart.md", "json", null],
      ["types/pie.md", "", "pie"],
      ["types/pie.md", "json", null]
    ])
    expect(all.filter((b) => b.type !== undefined).every((b) => b.summary.endsWith("no problems"))).toBe(true)
    expect(all.find((b) => b.type === "pie")?.words).toContain("Dogs 386")
    expect(all.find((b) => b.fence === "json")?.summary).toContain("names no diagram type")
  },
  "format-csv-flows": () => {
    // The file through Data.csv and the text through Mermaid's reader give one model.
    const fromCsv = Result.getOrThrow(csvFlows.fromCsv)
    expect(fromCsv).toEqual(csvFlows.fromMermaid)
    expect([fromCsv.nodes.length, fromCsv.links.length]).toEqual([17, 42])
  },
  "check-limits": () => {
    // Each limit is a typed answer: two reads fail TooLarge, a capped drawing is a too-large problem and no marks.
    const parts = limits.model.nodes.length + limits.model.edges.length
    const reason = (r: ReturnType<typeof limits.read>) => (Result.isFailure(r) ? r.failure.reason : undefined)
    expect(reason(limits.read({ maxParts: 100 }))).toMatchObject({ _tag: "TooLarge", limit: "parts", actual: parts })
    expect(reason(limits.read({ maxSource: 2000 }))).toMatchObject({ _tag: "TooLarge", limit: "source", max: 2000 })
    const capped = limits.drawn(20_000)
    expect([capped.problems.map((p) => p.code), capped.scene.marks.length]).toEqual([["too-large"], 0])
    const whole = limits.drawn()
    expect([whole.problems.some((p) => p.code === "too-large"), whole.scene.marks.length > 0]).toEqual([false, true])
  },
  "mcp-schema-write": async () => {
    // The YAML as text reads as no diagram; read and sent as a model, it checks clean and is drawn in words.
    const s = await Effect.runPromise(schemaWrite.session)
    expect(s.schema?.schema).toEqual({ $ref: "#/$defs/Gantt" })
    expect(s.asText).toContain("no reader here takes title")
    expect(s.checked).toMatch(/^gantt, .*: no problems$/)
    expect(s.words).toContain("Python 3.x support")
  },
  "mcp-choices": async () => {
    // The numbered states start with the moves into other columns; the agent's pick, number 1, moves the issue to Bug.
    const s = await Effect.runPromise(choices.session)
    expect(s.numbered[0]).toMatch(/into Bug$/)
    expect([s.picked, s.patch, s.ok]).toEqual([
      1,
      [{ op: "replace", path: `/cards/${s.card}/column`, value: "bug" }],
      true
    ])
  },
  "testing-property-models": async () => {
    // Three models of every type for the seed, each drawn with no error; the seed gives the same models again.
    const all = await Effect.runPromise(propertyModels.every)
    expect(all.map((r) => r.models)).toEqual(keys.map(() => 3))
    expect(all.flatMap((r) => r.errors)).toEqual([])
    const again = await Effect.runPromise(propertyModels.sample(Flowchart))
    expect(again).toEqual(await Effect.runPromise(propertyModels.sample(Flowchart)))
  },
  "testing-drag-states": async () => {
    // Every card's every state applies and checks clean.
    const states = await Effect.runPromise(dragStates.walked)
    expect(states.length).toBeGreaterThan(dragStates.model.cards.length)
    expect(states.filter((s) => s.errors.length > 0)).toEqual([])
  },
  "testing-every-example": () => {
    // The test for one example, run on this one and two others, gives what the docs' test checks: the declared
    // problems, the committed snapshots, safe SVGs.
    for (const id of ["testing-every-example", "flowchart-ready-gate", "check-limits"]) {
      const run = asTest.asTest(byId(id))
      expect(run.raised, id).toEqual(run.declared)
      for (const s of run.snapshots) expect(s.text, id).toBe(read(`test/snapshots/${id}.${s.width}.txt`))
      expect(run.svgs.every(Boolean), id).toBe(true)
    }
  },
  "effect-devtools-spans": async () => {
    // The program's own spans around the library's: draw, and inside it measuring, the layout and the paint.
    const spans = await Effect.runPromise(spansOf.spans)
    expect(spans.map((s) => [s.name, s.parent ?? null])).toEqual([
      ["program", null],
      ["read", "program"],
      ["check", "program"],
      ["effect-diagram/draw", "program"],
      ["effect-diagram/measure", "effect-diagram/draw"],
      ["effect-diagram/layout", "effect-diagram/draw"],
      ["effect-diagram/paint", "effect-diagram/draw"]
    ])
  },
  "effect-render-repo": async () => {
    // Two of the corpus's files, every text a PNG in a folder of the test's own, removed after by its exact path.
    const out = mkdtempSync(join(tmpdir(), "docs-render-"))
    try {
      const corpus = join(appDir, "../../packages/effect-diagram/test/corpus")
      const done = await Effect.runPromise(
        renderRepo.render(corpus, out, ["pie-docs.json", "gantt-docs.json"]).pipe(Effect.provide(renderRepo.platform))
      )
      expect(done.length).toBeGreaterThan(2)
      expect(done.filter((d) => d.failed !== undefined)).toEqual([])
      for (const d of done) expect(readFileSync(d.file).subarray(1, 4).toString()).toBe("PNG")
    } finally {
      rmSync(out, { recursive: true })
    }
  },
  "check-overlapping-words": async () => {
    // At 390 px the ClientHello wraps and the drawing says where; at 1440 nothing does; pinned, it scrolls.
    const narrow = await Effect.runPromise(overlapping.check(390))
    expect(narrow.width).toBe(390)
    expect(narrow.problems.map((p) => [p.code, p.at])).toEqual([["wrapped", "/steps/c->s/text"], [
      "form-changed",
      "/layout"
    ]])
    expect((await Effect.runPromise(overlapping.check(1440))).problems).toEqual([])
    const pinned = await Effect.runPromise(overlapping.check(390, ["as-written"]))
    expect(pinned.width).toBeGreaterThan(390)
    expect(pinned.problems.map((p) => p.code)).toEqual(["scrolls", "text-floor", "too-narrow"])
    expect(byId("check-overlapping-words").story).toContain(`it needs ${pinned.width} px`)
  },
  "format-own-arrows": () => {
    // The arrows read as the ready gate's flowchart: the same edges as its YAML, and they print back as written.
    const read = ownArrows.readFile("ready.arrows", ownArrows.file)
    if (Result.isFailure(read)) throw new Error("the arrows do not read")
    expect(read.success.type).toBe("flowchart")
    const model = Schema.decodeSync(ownArrows.arrows.codec)(ownArrows.file)
    const gate = Schema.decodeSync(Data.codec(Flowchart, "yaml"))(byId("flowchart-ready-gate").text)
    const ends = (m: typeof model) => m.edges.map((e) => [e.from, e.to, e.label])
    expect(ends(model)).toEqual(ends(gate))
    expect(Schema.encodeSync(ownArrows.arrows.codec)(model).trim()).toBe(ownArrows.file)
    // Mermaid's text still reads by its first word; the .arrows table names arrows alone; dot reads as neither.
    const reason = (r: ReturnType<typeof ownArrows.readFile>) => (Result.isFailure(r) ? r.failure.reason._tag : "read")
    expect(Result.isSuccess(ownArrows.readFile("gate.txt", "flowchart TD\n  a --> b"))).toBe(true)
    expect(reason(ownArrows.readFile("gate.arrows", "flowchart TD\n  a --> b"))).toBe("Unreadable")
    expect(reason(ownArrows.readFile("gate.txt", "dot\n  a -> b"))).toBe("Unreadable")
    const bad = ownArrows.readFile("ready.arrows", `${ownArrows.file}\npassed then merge`)
    if (Result.isSuccess(bad) || bad.failure.reason._tag !== "Unreadable") throw new Error("a bad line reads")
    expect(bad.failure.reason.problems.map((p) => [p.code, p.span?.line])).toEqual([[
      "syntax",
      ownArrows.file.split("\n").length + 1
    ]])
  },
  "drag-choices-sheet": () =>
    inFolder((dir) => {
      // The verbs and the bin give the same choices; the column move first, then each place in the column.
      expect(dragChoices.choices[0]?.key).toBe("into:column:columns/merged")
      for (const c of dragChoices.choices.slice(1)) expect(c.key).toMatch(/^order:\d+$/)
      expect(dragChoices.fromBin(dir)).toEqual(dragChoices.choices)
      expect(byId("drag-choices-sheet").also?.length).toBe(dragChoices.choices.length)
    }),
  "cli-check-in-ci": () =>
    inFolder((dir) => {
      // The flowchart group and the misspelt flow: the CLI exits 1 exactly where the diagram has an error.
      const group = all.filter((e) => catalogGroup(e.id) === "Flowchart" || e.id === "check-misspelt-node")
      const runs = ci.checkAll(dir, group)
      expect(runs.length).toBeGreaterThan(6)
      for (const r of runs) {
        const errors = prepareExample(byId(r.id)).found.some((p) => p.severity === "error")
        expect(r.status, r.id).toBe(errors ? 1 : 0)
      }
      expect(runs.filter((r) => r.status === 1).map((r) => r.id)).toEqual(["check-misspelt-node"])
    }),
  "cli-fix-yaml": () =>
    inFolder((dir) => {
      // check finds the dangling-ref with its retarget; edit writes that fix back, and the file checks clean.
      const run = cliFix.fix(dir)
      const fromTests = (text: string) =>
        (JSON.parse(text) as { model: { edges: Array<{ from: string; to: string }> } }).model.edges
          .filter((e) => e.from === "tests").map((e) => e.to)
      expect(run.checked.status).toBe(1)
      expect(run.checked.problems.map((p) => [p.code, p.at])).toEqual([["dangling-ref", "/edges/tests->lasw/to"]])
      expect(run.edited.status, run.edited.stderr).toBe(0)
      expect(run.again.status).toBe(0)
      expect(fromTests(run.after)).toEqual(["laws"])
      // check --fix makes the same fix in one step and writes the same file as edit --ops fix.json --write: the edge
      // retargeted to laws, not dropped as salvage drops it.
      expect(fromTests(run.fixed)).toEqual(["laws"])
      expect(run.fixed).toBe(run.after)
    }),
  "cli-diff-review": () =>
    inFolder((dir) => {
      // One change: the tests stage's label, in words and as a one-operation patch; the PNG is written.
      const run = review.diff(dir)
      expect(run.status).toBe(0)
      expect(run.answer.patch).toEqual([
        { op: "replace", path: "/nodes/tests/label", value: "tests: vitest effect-diagram, bench, docs" }
      ])
      expect(run.answer.words).toContain("tests")
      expect(run.png).toBe(true)
    }),
  "cli-describe": () =>
    inFolder((dir) => {
      // The bin's words are the description the sheet's SVG carries, and name every participant.
      const run = cliDescribe.describe(dir)
      expect(run.status).toBe(0)
      expect(run.answer.words).toBe(at(prepareExample(byId("cli-describe")), 390).scene.description)
      for (const name of ["Client", "Authorization endpoint", "Token endpoint"]) {
        expect(run.answer.words).toContain(name)
      }
    }),
  "cli-types-marks-look": () =>
    inFolder((dir) => {
      // 33 types listed; each area's box inside the one around it; a PNG no wider than the room at two pixels a px.
      const run = cliTypes.run(dir)
      expect(run.status).toEqual([0, 0, 0])
      expect(run.types).toHaveLength(33)
      expect(run.types).toEqual(expect.arrayContaining([expect.stringMatching(/^block: /)]))
      type Box = readonly [number, number, number, number]
      const boxOf = (id: string): Box => run.parts.find((p) => p.at === `/blocks/${id}`)?.box ?? [0, 0, 0, 0]
      const inside = ([x, y, w, h]: Box, [X, Y, W, H]: Box) => x >= X && y >= Y && x + w <= X + W && y + h <= Y + H
      expect(inside(boxOf("content"), boxOf("padding"))).toBe(true)
      expect(inside(boxOf("padding"), boxOf("border"))).toBe(true)
      expect(inside(boxOf("border"), boxOf("margin"))).toBe(true)
      expect([...run.png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
      expect(pngCli.sizeOf(run.png)[0] / 2).toBeLessThanOrEqual(390)
    }),
  "cli-schema-for-agents": () => {
    // The bin's answer: a draft 2020-12 Schema, the codes, and the example this page draws.
    const answer = schemaFor.guide("gantt")
    expect(answer.schema.dialect).toBe("draft-2020-12")
    expect(answer.codes.length).toBeGreaterThan(10)
    expect(answer.example.trimEnd()).toBe(byId("cli-schema-for-agents").text)
  },
  "mcp-client-config": () => {
    // The server answers the start of a session as it did when recorded.
    expect(mcpConfig.exchange()).toEqual(recorded("mcp-client-config.session.json"))
  },
  "format-five-languages": () => {
    // Each of the five texts reads back, by its own codec, to the model the Mermaid gave.
    expect(Object.keys(five.texts)).toEqual(["mermaid", "yaml", "json", "json5", "toml"])
    for (const [language, model] of Object.entries(five.readBack)) expect(model, language).toEqual(five.model)
  },
  "format-csv-series": () => {
    // The first column names the rows, the mean is the one series; the text is what the codec wrote for it.
    expect(csvSeries.model.series.map((s) => [s.kind, s.title])).toEqual([["line", "CO₂ (ppm), annual mean"]])
    expect(csvSeries.model.rows[0]).toEqual({ label: "1959", values: [315.98] })
    expect(csvSeries.model.rows.length).toBe(67)
    expect(csvSeries.model.x).toEqual({ title: "year", min: 1959, max: 2025 })
    expect(byId("format-csv-series").text).toBe(csvSeries.text)
    expect(csvSeries.readBack).toEqual(csvSeries.model)
  },
  "check-gantt-missing-dependency": () => {
    // The read goes on with one problem, at the model's path and the text's span. v24curent is five edits from v24c,
    // past its reach of three, so the problem offers no fix rather than guess.
    const [problem] = ganttCheck.problems
    expect(ganttCheck.read._tag).toBe("Success")
    expect(ganttCheck.problems).toHaveLength(1)
    expect(problem).toMatchObject({ code: "gantt/dropped-ref", severity: "warning", at: "/tasks/v24a/after/0" })
    expect(ganttCheck.underlined(problem?.span)).toBe("Active LTS :v24a, after v24curent, 2026-10-20")
    expect(problem?.fix).toBeUndefined()
  },
  "check-contrast-dark": () => {
    // The swapped token is the one problem, in dark only; its fix passes the audit.
    expect(contrastDark.problems.map((p) => [p.code, p.at])).toEqual([["low-contrast", "/dark/text"]])
    expect(contrastDark.again).toEqual([])
  },
  "effect-schema-problems": () => {
    // The Schema alone fails; the problems name both issues at their pointers, and the fix makes the input check.
    expect(schemaProblems.decoded._tag).toBe("Failure")
    expect(schemaProblems.problems.map((p) => [p.code, p.at])).toEqual([
      ["unknown-field", "/entities/NODE/attributes/1/nmae"],
      ["missing-field", "/entities/NODE/attributes/1/name"]
    ])
    expect(schemaProblems.fixed._tag).toBe("Success")
  },
  "testing-testfont": () => {
    // Every label is 7 px a character at 14 px, and every node is its label and 14 px each side.
    for (const n of testFont.nodes) {
      expect(n.measured, n.part).toBe(n.label.length * 7)
      expect(n.width, n.part).toBe(n.label.length * 7 + 28)
    }
  },
  "effect-layers-fonts": () => {
    // The same program under two Layers: Geist's tables and the test font measure the same label apart.
    expect(layers.widthOf(layers.drawn.geist.scene, "Mermaid text")).toBeCloseTo(87.7, 1)
    expect(layers.widthOf(layers.drawn.testFont.scene, "Mermaid text")).toBe(84)
  },
  "look-one-theme-all-types": () => {
    // All 33 drawn in the look at both widths, each painting its text with USWDS's tokens, nothing above a note.
    expect(new Set(oneLook.drawn.map((d) => d.key)).size).toBe(33)
    for (const d of oneLook.drawn) {
      expect(d.text, `${d.key} ${d.width}`).toEqual({ light: "#1b1b1b", dark: "#f0f0f0" })
      expect(d.problems, `${d.key} ${d.width}`).toEqual([])
    }
    // The sheet holds the other 32 under the first; the story's count of types a rule leaves alone is measured.
    expect(byId("look-one-theme-all-types").also).toHaveLength(32)
    expect(byId("look-one-theme-all-types").story).toContain(`nothing in ${oneLook.ignoringRules.length} types`)
  },
  "look-light-dark-system": () => {
    // One scene written three ways: the same marks in the same places, only the colours differ.
    expect(lightDark.marks(lightDark.svg.dark)).toBe(lightDark.marks(lightDark.svg.light))
    expect(lightDark.marks(lightDark.svg.auto)).toBe(lightDark.marks(lightDark.svg.light))
    expect(lightDark.svg.dark).not.toBe(lightDark.svg.light)
    expect(lightDark.svg.auto).toContain("prefers-color-scheme:dark")
  },
  "motion-edit-plays": () => {
    const { came, went, moved } = edit.changes(edit.from, edit.to)
    expect(went).toEqual(["edges/vary->asked", "nodes/asked", "edges/asked->validate", "edges/asked->nocache"])
    expect(came).toEqual(["edges/vary->nocache"])
    expect(moved).toContain("nodes/fresh")
    // Halfway, what went is half faded; the transition starts and ends on the two drawings exactly.
    const half = edit.transition.at(edit.transition.duration / 2).marks.filter((m) => m.part === "nodes/asked")
    expect(half.length).toBeGreaterThan(0)
    for (const m of half) expect(m.paint?.opacity).toBeCloseTo(0.5)
    expect(edit.transition.at(0)).toEqual(edit.from)
    expect(edit.transition.at(edit.transition.duration)).toEqual(edit.to)
  },
  "motion-reduced": () => {
    // Both plans end on the same scene and take as long; halfway, only the staged one has marks between their ends.
    const { reduced: less, staged } = reduced
    expect(less.duration).toBe(staged.duration)
    expect(less.at(less.duration)).toEqual(staged.at(staged.duration))
    const [from, to] = [reduced.placed(staged.from), reduced.placed(staged.to)]
    const between = (t: typeof staged) =>
      [...reduced.placed(t.at(t.duration / 2))].filter(([id, at]) => at !== from.get(id) && at !== to.get(id))
    expect(between(staged).length).toBeGreaterThan(0)
    expect(between(less)).toEqual([])
  },
  "room-phone-desktop": () => {
    // Two forms between 320 and 1440 px: the narrow one on a phone, wide at 1200; neither sets text under 12 px.
    expect(room.forms.map((f) => f.form)).toEqual(["rail", "wide"])
    expect([room.formAt(390), room.formAt(1200)]).toEqual(["rail", "wide"])
    for (const f of room.forms) expect(f.smallestText).toBeGreaterThanOrEqual(12)
  },
  "look-uswds-tokens": () => {
    // Every pair the look promises passes, and six types draw in it with no problem but the narrow form's notes.
    expect(uswds.audit).toEqual([])
    expect(uswds.six.map((d) => d.type)).toEqual(["flowchart", "xychart", "gantt", "sequence", "pie", "er"])
    for (const d of uswds.six) expect(d.problems.filter((p) => p.severity !== "info"), d.id).toEqual([])
    // The sheet draws in it: the example's scene paints with the USWDS tokens, light and dark.
    const scene = at(prepareExample(byId("look-uswds-tokens")), 1440).scene
    expect(scene.palette["text"]).toEqual({ light: "#1b1b1b", dark: "#f0f0f0" })
    expect(scene.palette["border"]).toEqual({ light: "#71767a", dark: "#a9aeb1" })
  },
  "mcp-agent-fix": async () => {
    // The session replayed answers what was recorded, turn by turn: drift fails here.
    expect(await Effect.runPromise(agentFix.session)).toEqual(recorded("mcp-agent-fix.session.json"))
  },
  "morph-bars-pie-donut": () => {
    // Every bar pairs with its own slice, by the folder they share as their key, and the morph runs between them.
    for (const pair of morph.pairs(morph.scenes.bars, morph.scenes.pie)) {
      expect(pair.from, pair.folder).toBeDefined()
      expect(pair.to, pair.folder).toBe(`slices/${pair.folder}`)
    }
    expect(morph.toPie.at(0)).toBe(morph.toPie.from)
    expect(morph.toPie.at(morph.toPie.duration)).toBe(morph.toPie.to)
    expect(morph.toDonut.at(morph.toDonut.duration)).toBe(morph.scenes.donut)
  },
  "drag-kanban-cards": async () => {
    // The card goes into Merged, and the page was asked once to keep it.
    const merged = await Effect.runPromise(kanbanDrag.mergeLane("ex-features"))
    expect(merged).toEqual({
      asked: [{ by: "user", patch: [{ op: "replace", path: "/cards/lane_ex_features/column", value: "merged" }] }],
      column: "merged",
      version: 1
    })
  },
  "format-mermaid-roundtrip": () => {
    // Reading and writing back give the text unchanged; the rename changes one line.
    expect(roundtrip.changed(byId("format-mermaid-roundtrip").text, roundtrip.after)).toEqual([
      { before: "  FINWAIT_2 : FINWAIT-2", after: "  FINWAIT_2 : FIN-WAIT-2" }
    ])
    expect(roundtrip.model.states).toHaveLength(11)
    expect(roundtrip.model.transitions).toHaveLength(20)
  },
  "png-cli-draw": () =>
    inFolder((dir) => {
      const run = pngCli.draw(dir, 390)
      expect(run.status, run.stderr).toBe(0)
      expect([...run.png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
      const [width] = pngCli.sizeOf(run.png)
      // At 390 px of room, the PNG is no wider than the room (at the bin's pixel ratio).
      expect(width).toBeGreaterThan(0)
      expect(width / 2).toBeLessThanOrEqual(390)
    }),
  "custom-commit-calendar": () => {
    // Every day in the range is a cell, its count written in it when it has commits; the counts add up to the log.
    const p = prepareExample(byId("custom-commit-calendar"))
    const model = p.checked as { cells: ReadonlyArray<{ id: string; value: number }>; columns: ReadonlyArray<unknown> }
    const days = JSON.parse(data("commits-per-day.json").text) as { days: ReadonlyArray<{ commits: number }> }
    expect(model.cells.reduce((n, c) => n + c.value, 0)).toBe(days.days.reduce((n, d) => n + d.commits, 0))
    for (const width of [390, 1440]) {
      const scene = at(p, width).scene
      const numbers = scene.marks.filter((m) => m._tag === "Text" && m.id.endsWith(":value"))
      expect(numbers, `${width}`).toHaveLength(model.cells.filter((c) => c.value > 0).length)
      expect(scene.width, `${width}`).toBeLessThanOrEqual(390)
    }
    // A cell in a week that isn't there is a dangling-ref before anything draws.
    const broken = { ...model, cells: [...model.cells, { id: "x", row: "mon", column: "w1999-01-04", value: 1 }] }
    expect(Diagram.problems(Grid)(broken).map((x) => x.code)).toContain("dangling-ref")
  },
  "custom-coverage-matrix": () => {
    // Wide, each column carries its group's name; narrow, a number, and the key below names the group.
    const p = prepareExample(byId("custom-coverage-matrix"))
    const model = p.checked as { columns: ReadonlyArray<{ id: string; label: string }> }
    const heads = (width: number) =>
      at(p, width).scene.marks.flatMap((m) =>
        m._tag === "Text" && m.id.endsWith(":label") && m.part?.startsWith("columns/") ? [m.lines.join(" ")] : []
      )
    expect(heads(1440)).toEqual(model.columns.map((c) => c.label))
    expect(heads(390)).toEqual(model.columns.map((_, i) => `${i + 1}`))
    expect(at(p, 390).scene.marks.filter((m) => m.id.endsWith(":key"))).toHaveLength(model.columns.length)
    for (const width of [390, 1440]) expect(at(p, width).scene.width, `${width}`).toBeLessThanOrEqual(width)
  },
  "custom-route-strip": () => {
    const e = byId("custom-route-strip")
    const p = prepareExample(e)
    const model = p.checked as { stops: ReadonlyArray<{ id: string }>; hops: ReadonlyArray<unknown> }
    // Across a wide screen every stop sits on one line; down a phone, one under another.
    const stopsAt = (width: number) => at(p, width).scene.marks.filter((m) => m._tag === "Ellipse")
    const ys = new Set(stopsAt(1440).map((m) => (m._tag === "Ellipse" ? m.cy : 0)))
    const xs = new Set(stopsAt(390).map((m) => (m._tag === "Ellipse" ? m.cx : 0)))
    expect([ys.size, xs.size]).toEqual([1, 1])
    expect(stopsAt(390)).toHaveLength(model.stops.length)
    // Diagram.network draws the same model from the Schema alone: a box for each stop, a line for each hop.
    const network = at(alsoAs(p, RouteNetwork), 1440).scene
    for (const s of model.stops) expect(network.marks.some((m) => m.part === `stops/${s.id}`), s.id).toBe(true)
    expect(new Set(network.marks.filter((m) => m.part?.startsWith("hops/")).map((m) => m.part)).size)
      .toBe(model.hops.length)
    // The checks come from the two marks: a hop to a stop that isn't there is a dangling-ref, with a fix.
    const broken = { ...model, hops: [...model.hops, { from: "MLBR", to: "SFOO" }] }
    const [problem] = Diagram.problems(RouteNetwork)(broken)
    expect(problem).toMatchObject({ code: "dangling-ref", at: "/hops/MLBR->SFOO/to" })
    expect(problem?.fix?.length).toBeGreaterThan(0)
  },
  "check-every-problem-code": () => {
    // A case for every built-in code and every type's own code (`Diagram.codes`), in declared order; each model
    // raises its code at the table's severity, with a fix exactly where the table says its problems carry one.
    const found = everyCode.raise()
    expect(found.map((c) => c.code)).toEqual(Problem.codes.map((c) => c.code))
    for (const c of Problem.codes) {
      const problem = found.find((f) => f.code === c.code)?.problem
      expect(problem?.severity, c.code).toBe(c.severity)
      expect(problem?.fix !== undefined, c.code).toBe(c.fix !== undefined)
    }
    const typeDeclared = keys.flatMap((k) => codecs[k].diagram.codes)
    const foundTypes = everyCode.raiseTypeCodes()
    expect(foundTypes.map((c) => c.code).toSorted()).toEqual(typeDeclared.map((c) => c.code).toSorted())
    for (const c of typeDeclared) {
      const problem = foundTypes.find((f) => f.code === c.code)?.problem
      expect(problem?.severity, c.code).toBe(c.severity)
      expect(problem?.fix !== undefined, c.code).toBe(c.fix !== undefined)
    }
    // Both boards draw them all, a column for each severity.
    const e = byId("check-every-problem-code")
    const p = prepareExample(e)
    expect(at(p, 390).scene.description).toBe(
      "A kanban board of 34 cards in 3 columns (Errors 7, Warnings 20, Notes 7)."
    )
    const typesBoard = alsoOf(e, p, e.also![0]!)
    expect(typesBoard.found.filter((q) => q.severity !== "info")).toEqual([])
    expect(at(typesBoard, 390).scene.description).toBe(
      "A kanban board of 50 cards in 3 columns (Errors 7, Warnings 42, Notes 1)."
    )
  },
  "format-lazy-grammars": async () => {
    const e = byId("format-lazy-grammars")
    // Before any reader loads, the text is a typed failure: Unreadable, with the syntax problem that says why.
    const before = lazy.readWithLoaded(e.text)
    const reason = Result.isFailure(before) ? before.failure.reason : undefined
    expect(reason?._tag).toBe("Unreadable")
    expect(reason?._tag === "Unreadable" && reason.problems[0]?.message).toMatch(/no reader here takes/)
    // The first word names sequence: its reader alone loads, and the same text reads with no problem.
    const { loaded, read: after } = await lazy.readLazily(e.text)
    expect(loaded).toEqual(["sequence"])
    expect(Result.isSuccess(after) && [after.success.type, after.success.problems]).toEqual(["sequence", []])
    // The weights are every type's chunk, and one reader is a small part of all 33.
    const w = JSON.parse(data("playground-readers.json").text) as {
      reading: number
      all: number
      types: ReadonlyArray<{ type: string; gzipped: number }>
    }
    expect(w.types.map((t) => t.type).toSorted()).toEqual([...keys].toSorted())
    const sequence = w.types.find((t) => t.type === "sequence")?.gzipped ?? Infinity
    expect(w.reading + sequence).toBeLessThan(w.all / 4)
  },
  "genui-ghost-diagram": () => {
    // Word by word, the ghost is sankey's example from the first word and flowchart's from "decision" to the end.
    const ghosts = Effect.runSync(ghost.ghosts)
    expect(ghosts).toHaveLength(ghost.question.split(" ").length)
    expect(ghost.changes(ghosts).map((g) => [g.words, g.word, g.type])).toEqual([
      [1, "Where", "sankey"],
      [9, "decision", "flowchart"]
    ])
    // Every ghost reads and checks clean, and the page draws the last one.
    for (const g of ghosts) expect(g.problems ?? 0, `${g.words}`).toBe(0)
    expect(byId("genui-ghost-diagram").text).toBe(ghosts.at(-1)?.example)
  },
  "genui-page-edit": () => {
    // The guide's edit lands whole: one block, after the drawing it follows; its inverse puts the page back.
    if (Result.isFailure(pageEdit.yours)) throw new Error(pageEdit.yours.failure)
    const yours = pageEdit.yours.success
    const ids = (blocks: ReadonlyArray<{ id: string }>) => blocks.map((b) => b.id)
    const added = ids(yours.blocks).filter((id) => !ids(pageEdit.page.blocks).includes(id))
    expect(added).toHaveLength(1)
    expect(ids(yours.blocks)[ids(yours.blocks).indexOf(added[0] ?? "") - 1]).toBe("draw-drawn")
    const back = Document.apply(yours, pageEdit.undo, pageEdit.checked)
    expect(Result.isSuccess(back) && back.success).toEqual(pageEdit.page)
    // Each refusal is whole, and says why.
    const why = Object.fromEntries(
      Object.entries(pageEdit.refused).map(([k, r]) => [k, Result.isFailure(r) ? r.failure : "applied"])
    )
    expect(why["outside"]).toMatch(/^the edit breaks the policy/)
    expect(why["broken"]).toMatch(/^the page no longer decodes/)
    expect(why["unchecked"]).toBe("block mine: a diagram the library did not check")
    expect(why["long"]).toMatch(/^the edit breaks the policy.*at most 20/)
  },
  "effect-board-component": async () => {
    // The page's buttons pin messages on the board, and the board's own keys move the page: both ways, one state.
    const said = await Effect.runPromise(boardComponent.session)
    const [first, second, third] = boardComponent.steps
    expect(said.map(([action, , board]) => [action, board])).toEqual([
      ["load", ""],
      ["Next", first],
      ["Next", second],
      ["ArrowDown on the board", third],
      ["Back", second]
    ])
    expect(said.map(([, page]) => page.split(":")[0])).toEqual([
      "Nothing pinned.",
      "Message 1 of 4",
      "Message 2 of 4",
      "Message 3 of 4",
      "Message 2 of 4"
    ])
  },
  "custom-periodic-table": () => {
    const p = prepareExample(byId("custom-periodic-table"))
    const model = p.checked as periodic.Model
    // Every element has a cell of its own, where the table puts it: the places come from the configurations.
    expect(model.elements).toHaveLength(118)
    expect(new Set(model.elements.map((e) => `${e.row}:${e.column}`)).size).toBe(model.elements.length)
    const place = (id: string) => model.elements.filter((e) => e.id === id).map((e) => [e.row, e.column])
    expect(["H", "He", "Pd", "Og", "La", "Lr"].flatMap(place)).toEqual([[1, 1], [1, 18], [5, 10], [7, 18], [8, 3], [
      9,
      17
    ]])
    // Wide, hydrogen and helium share a row; at 390 the table turns and they share a column.
    const cell = (width: number, id: string) =>
      at(p, width).scene.marks.find((m) => m._tag === "Rect" && m.id === `elements/${id}`)
    const [h, he] = [cell(1440, "H"), cell(1440, "He")]
    expect(h?._tag === "Rect" && he?._tag === "Rect" && h.y === he.y && h.x < he.x).toBe(true)
    const [hn, hen] = [cell(390, "H"), cell(390, "He")]
    expect(hn?._tag === "Rect" && hen?._tag === "Rect" && hn.x === hen.x && hn.y < hen.y).toBe(true)
    for (const width of [390, 1440]) expect(at(p, width).scene.width, `${width}`).toBeLessThanOrEqual(width)
    // An element in a category that isn't there is a dangling-ref before anything draws.
    const [hydrogen] = model.elements
    if (hydrogen === undefined) throw new Error("no hydrogen")
    const broken = { ...model, elements: [...model.elements, { ...hydrogen, id: "Xx", category: "nowhere" }] }
    expect(Diagram.problems(periodic.PeriodicTable)(broken).map((x) => x.code)).toContain("dangling-ref")
  },
  "railroad-uri-abnf": async () => {
    const steps = await Effect.runPromise(uriZoom.session)
    const scale = (s: uriZoom.Step | undefined) => Number(s?.zoom.split(" ")[0])
    expect(steps.map((s) => s.did)).toEqual(["mounted", "+", "Control and the wheel", "0"])
    expect(steps.map(scale)).toEqual([1, 1.25, expect.any(Number), 1])
    expect(scale(steps[2])).toBeGreaterThan(1.25)
    for (const s of steps) expect(s.draws, s.did).toBe(0)
  },
  "railroad-semver": () => {
    expect(semverCheck.cleanProblems).toEqual([])
    expect(semverCheck.duplicateProblems.map((p) => [p.code, p.severity])).toEqual([["duplicate-id", "error"]])
    expect(Result.isSuccess(semverCheck.repaired)).toBe(true)
    if (Result.isSuccess(semverCheck.repaired)) {
      expect(Diagram.problems(codecs.railroad.diagram)(semverCheck.repaired.success)).toEqual([])
    }
    expect(Result.isFailure(semverCheck.unclosed)).toBe(true)
    if (Result.isFailure(semverCheck.unclosed) && semverCheck.unclosed.failure.reason._tag === "Unreadable") {
      const [first] = semverCheck.unclosed.failure.reason.problems
      expect([first?.code, first?.severity, first?.span?.line]).toEqual(["syntax", "error", 13])
    }
  },
  "drag-xychart-draw-guess": async () => {
    // Drag 2021 up to place a mid-decade guess, then drag 2025 up and drop to reveal NOAA's measured curve; a third
    // drag after reveal is offered nothing, and historical points (1995) stay fixed.
    const truth = Schema.decodeUnknownSync(XyModel)(JSON.parse(byId("drag-xychart-draw-guess").text))
    const played = await Effect.runPromise(
      Effect.gen(function*() {
        const s = yield* Testing.TestSession.make(XyChart)(xychartGuess.unplaced(truth), {
          animate: false,
          width: 960,
          drag: xychartGuess.guess(truth)
        })
        // Historical point stays fixed.
        const hist = yield* s.at("rows/1995")
        yield* s.drag(hist, { x: hist.x, y: hist.y - 60 })
        const afterHist = (yield* s.state).version
        // Mid-decade point updates the single-series guess.
        const mid = yield* s.at("rows/2021")
        yield* s.drag(mid, { x: mid.x, y: mid.y - 50 })
        const afterMid = yield* s.state
        // Dropping 2025 reveals NOAA's measured series beside "Your guess".
        const end = yield* s.at("rows/2025")
        yield* s.drag(end, { x: end.x, y: end.y - 90 })
        const afterReveal = yield* s.state
        // Once revealed, dragging 2023 is refused / stays.
        const again = yield* s.at("rows/2023")
        yield* s.drag(again, { x: again.x, y: again.y - 40 })
        return { afterHist, afterMid, afterReveal, final: yield* s.state }
      }).pipe(
        Effect.scoped,
        Effect.provideService(Text.TextMetrics, Text.metricsBuiltin),
        Effect.provide(TestClock.layer())
      )
    )
    const base = truth.rows.find((r) => r.label === xychartGuess.anchor)?.values[0] ?? 0
    expect(played.afterHist).toBe(0)
    expect(played.afterMid.version).toBe(1)
    expect(played.afterMid.model.series).toHaveLength(1)
    const midGuess = played.afterMid.model.rows.find((r) => r.label === "2021")?.values[0] ?? 0
    expect(midGuess).toBeGreaterThan(base)
    expect(played.afterReveal.version).toBe(2)
    expect(played.afterReveal.model.series.map((s) => s.title)).toEqual([xychartGuess.yours, xychartGuess.measured])
    const row2021 = played.afterReveal.model.rows.find((r) => r.label === "2021")
    const row2025 = played.afterReveal.model.rows.find((r) => r.label === "2025")
    const actual2025 = truth.rows.find((r) => r.label === "2025")?.values[0] ?? 0
    expect(row2021?.values[0]).toBe(midGuess)
    expect(row2025?.values[0]).toBeGreaterThan(base)
    expect(row2025?.values[1]).toBe(actual2025)
    expect(Math.abs((row2025?.values[0] ?? 0) * 100 - Math.round((row2025?.values[0] ?? 0) * 100))).toBeLessThan(1e-9)
    expect(played.final.version).toBe(2)
    const page = await Effect.runPromise(CurveGuess.render("board", { model: truth, width: 960, label: "curve guess" }))
    expect(page.html).toContain("Mauna Loa")
  }
}

describe("every example's code", () => {
  const withCode = all.filter((e) => e.code !== undefined)

  it("has its check here", () => {
    expect(withCode.map((e) => e.id).filter((id) => !(id in checks))).toEqual([])
  })

  it("is shown whole: the sheet's text is the file", () => {
    for (const e of withCode) expect(e.code?.text, e.id).toBe(read(`examples/code/${e.code?.file}`))
  })
})

describe.each(Object.entries(checks))("%s", (_, check) => {
  it("does what its story says", check)
})
