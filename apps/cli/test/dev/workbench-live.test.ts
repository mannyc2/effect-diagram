/**
 * The workbench's live tail (`src/dev/workbench/live.ts`): each look reads at most a mebibyte and counts what it read,
 * a line longer than a bundle may hold is passed over whole, a bundle cut short or replaced is tailed from its start, a
 * start inside a line starts at the line, and the route reads `at` and `Last-Event-ID` as offsets.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as Bundle from "../../src/dev/bundle.ts"
import * as Workbench from "../../src/dev/workbench.ts"
import * as Live from "../../src/dev/workbench/live.ts"
import { allLines, folderOf, observedRun, runOf, served, Services, text } from "./workbench-fixtures.ts"

const utf8 = new TextEncoder()
const bytesOf = (line: string) => utf8.encode(line).length

/** A bundle's NDJSON lines: its header, spans, entries and footer. */
const linesOf = (run: string) =>
  Effect.map(Bundle.ndjsonText(runOf(run, 1)), (all) => Array.filter(String.split(all, "\n"), String.isNonEmpty))

/** What an event names: its case and its id. */
const named = (event: string) => {
  const id = /^id: (\d+)$/m.exec(event)?.[1]
  const name = /^event: (\w+)$/m.exec(event)?.[1]
  return `${name ?? ""}@${id ?? ""}`
}

/** Looks until the tail has read all of its bundle, every event they made. */
const drained = (tail: Live.Tail) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const events: Array<string> = []
    while (tail.offset < globalThis.Number((yield* fs.stat(tail.file)).size)) {
      events.push(...(yield* Live.look(tail)))
    }
    return events
  })

describe("the live tail's looks (H22)", () => {
  it.effect("reads at most a mebibyte a look, and moves on by what it read", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const file = `${yield* folderOf}/big.ndjson`
      const [header = ""] = yield* linesOf("big")
      const filler = `{"_tag":"Filler","pad":"${String.repeat("x", 1000)}"}`
      const lines = [header, ...Array.makeBy(2600, () => filler)]
      yield* fs.writeFileString(file, `${Array.join(lines, "\n")}\n`)
      const tail = yield* Live.begin(file, 0, undefined)
      const first = yield* Live.look(tail)
      expect(tail.offset).toBe(Live.CHUNK)
      // The whole lines in the first mebibyte, the one it ends inside kept for the next look.
      const whole = Math.floor((Live.CHUNK - bytesOf(header) - 1) / (bytesOf(filler) + 1))
      expect(first).toHaveLength(1 + whole)
      expect(tail.start).toBe(bytesOf(header) + 1 + whole * (bytesOf(filler) + 1))
      const rest = yield* drained(tail)
      expect(first.length + rest.length).toBe(lines.length)
      expect(named(rest[rest.length - 1] ?? "")).toBe(`invalid@${bytesOf(`${Array.join(lines, "\n")}\n`)}`)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("passes over a line longer than a bundle may hold, its tail too", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const file = `${yield* folderOf}/long.ndjson`
      const [header = "", span = ""] = yield* linesOf("long")
      const long = String.repeat("y", Live.LINE + 10)
      yield* fs.writeFileString(file, `${header}\n${long}\n${span}\n`)
      const tail = yield* Live.begin(file, 0, undefined)
      const events = yield* drained(tail)
      // Only the header and the span: no `invalid` event of the long line's last bytes.
      const end = bytesOf(header) + 1 + Live.LINE + 10 + 1 + bytesOf(span) + 1
      expect(Array.map(events, named)).toEqual([`header@${bytesOf(header) + 1}`, `span@${end}`])
      expect(tail.discarding).toBe(false)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("tails a bundle cut short, or replaced by another file, from its start", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* folderOf
      const file = `${folder}/run.ndjson`
      const [header = "", span = "", other = ""] = yield* linesOf("run")
      yield* fs.writeFileString(file, `${header}\n${span}\n`)
      const tail = yield* Live.begin(file, 0, undefined)
      expect(Array.map(yield* Live.look(tail), named)).toEqual([
        `header@${bytesOf(header) + 1}`,
        `span@${bytesOf(header) + bytesOf(span) + 2}`
      ])

      // Cut short: read again from 0.
      yield* fs.writeFileString(file, `${header}\n`)
      expect(Array.map(yield* Live.look(tail), named)).toEqual([`header@${bytesOf(header) + 1}`])

      // Replaced by a rename with a longer file: the old offset means nothing in the new one.
      const next = `${folder}/next.ndjson`
      yield* fs.writeFileString(next, `${other}\n${header}\n${span}\n`)
      yield* fs.rename(next, file)
      const replaced = yield* Live.look(tail)
      expect(named(replaced[0] ?? "")).toBe(`span@${bytesOf(other) + 1}`)
      expect(replaced).toHaveLength(3)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("starts inside a line at its beginning, or past it when it began too far back", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const file = `${yield* folderOf}/mid.ndjson`
      const [header = "", span = ""] = yield* linesOf("mid")
      const wide = `{"pad":"${String.repeat("z", Live.BACK + 10)}"}`
      yield* fs.writeFileString(file, `${header}\n${span}\n${wide}\n${span}\n`)
      const inSpan = yield* Live.begin(file, bytesOf(header) + 5, undefined)
      expect(inSpan.offset).toBe(bytesOf(header) + 1)
      const atLine = yield* Live.begin(file, bytesOf(header) + 1, undefined)
      expect(atLine.offset).toBe(bytesOf(header) + 1)
      // Deep in the wide line, its beginning is more than BACK bytes back: the tail starts at the next line.
      const deep = bytesOf(header) + bytesOf(span) + 2 + Live.BACK + 5
      const past = yield* Live.begin(file, deep, undefined)
      expect(past.discarding).toBe(true)
      expect(Array.map(yield* drained(past), named)).toEqual([
        `span@${bytesOf(header) + 2 * bytesOf(span) + bytesOf(wide) + 4}`
      ])
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it("reads an offset as a whole number of bytes a JavaScript number holds exactly", () => {
    expect(Array.map(["0", "12", "9007199254740991"], Live.offsetOf)).toEqual([0, 12, 9007199254740991])
    for (const wrong of ["", "-1", "1.5", "1e3", " 1", "0x10", "9007199254740992", "12345678901234567", "NaN"]) {
      expect([wrong, Live.offsetOf(wrong)]).toEqual([wrong, undefined])
    }
  })
})

describe("the live tail's route (/api/live, H22)", () => {
  /** A bundle's header and two spans, and the offsets just past each. */
  const written = Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const file = `${yield* folderOf}/live.ndjson`
    const [header = "", one = "", two = ""] = yield* linesOf("live")
    yield* fs.writeFileString(file, `${header}\n${one}\n${two}\n`)
    const ends = [
      bytesOf(header) + 1,
      bytesOf(header) + bytesOf(one) + 2,
      bytesOf(header) + bytesOf(one) + bytesOf(two) + 3
    ]
    return { file, ends }
  })

  /** The events a tail sends first: what its first look found. */
  const firstEvents = (response: Response, count: number) =>
    Effect.gen(function*() {
      const reader = response.body?.getReader()
      if (reader === undefined) return []
      yield* Effect.addFinalizer(() => Effect.promise(() => reader.cancel()))
      const decoder = new TextDecoder()
      const received: Array<string> = []
      while (Array.filter(String.split(Array.join(received, ""), "\n\n"), String.includes("event:")).length < count) {
        const chunk = yield* Effect.promise(() => reader.read())
        if (chunk.done) break
        received.push(decoder.decode(chunk.value, { stream: true }))
      }
      return Array.map(Array.filter(String.split(Array.join(received, ""), "\n\n"), String.includes("event:")), named)
    }).pipe(Effect.timeout("10 seconds"))

  it.live("starts at ?at=, resumes at a Last-Event-ID, and starts over past the end", () =>
    Effect.gen(function*() {
      const { ends, file } = yield* written
      const [afterHeader = 0, afterOne = 0, afterTwo = 0] = ends
      const get = yield* served({ from: file })
      expect(yield* firstEvents(yield* get(`/api/live?at=${afterHeader}`), 2)).toEqual([
        `span@${afterOne}`,
        `span@${afterTwo}`
      ])
      expect(yield* firstEvents(yield* get("/api/live?at=start", { "last-event-id": `${afterOne}` }), 1)).toEqual([
        `span@${afterTwo}`
      ])
      // A Last-Event-ID that is no offset is passed over; one past the end starts over.
      expect(yield* firstEvents(yield* get(`/api/live?at=${afterOne}`, { "last-event-id": "-5" }), 1)).toEqual([
        `span@${afterTwo}`
      ])
      expect(yield* firstEvents(yield* get("/api/live", { "last-event-id": `${afterTwo + 100}` }), 1)).toEqual([
        `header@${afterHeader}`
      ])
      const wrong = yield* get("/api/live?at=later")
      expect(wrong.status).toBe(400)
      expect(wrong.headers.get("content-type")).toContain("application/problem+json")
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.live("names a breadcrumb's line for its case, so the page can tell a span began", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const file = `${yield* folderOf}/observed.ndjson`
      const lines = yield* allLines(observedRun("observed"))
      const crumb = Option.getOrThrow(Array.findFirst(lines, String.includes(`"_tag":"Breadcrumb"`)))
      yield* fs.writeFileString(file, `${lines[0]}\n${crumb}\n`)
      const get = yield* served({ from: file })
      const events = yield* firstEvents(yield* get("/api/live?at=start"), 2)
      expect(events[1]).toBe(`breadcrumb@${bytesOf(lines[0] ?? "") + bytesOf(crumb) + 2}`)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("tells the page the length its report was read from, and the standalone report nothing", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { ends, file } = yield* written
      const page = yield* text(yield* (yield* served({ from: file }))("/"))
      expect(page).toContain(`<body data-live-at="${ends[2]}">`)
      const report = `${yield* folderOf}/report/page.html`
      yield* Workbench.writeReport(report, { from: file })
      expect(yield* fs.readFileString(report)).toContain("<body>\n")
      // A bundle that is not being written (not NDJSON) has no live tail.
      const bin = `${yield* folderOf}/run.bin`
      yield* Bundle.writeBundle(bin, runOf("bin", 1))
      expect(yield* text(yield* (yield* served({ from: bin }))("/"))).toContain("<body>\n")
    }).pipe(Effect.scoped, Effect.provide(Services)))
})
