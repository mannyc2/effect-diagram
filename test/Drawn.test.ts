/**
 * Every drawing of the corpus, held still. `test/corpus/drawn.json` keeps a short hash of the SVG that each of
 * Mermaid's documented examples draws as. A change to the library that changes a drawing fails here and names
 * the example. So a change that should move nothing, such as a new reader behind the same model or a module
 * moved to another folder, can be shown to move nothing, and a change that means to move a drawing is seen for
 * every drawing it touches.
 *
 * This holds a drawing as it is. It doesn't say the drawing is right. A test that says where a part belongs
 * does that, as `test/Direction.test.ts` does for a diagram's direction.
 *
 * When a change is meant, write the file again, and say in the commit which drawings changed and why:
 *
 *   UPDATE_DRAWN=1 bun x vitest run test/Drawn.test.ts
 *
 * `test/corpus/named.json` keeps, the same way, a short hash of what each example names: each mark's id and the
 * part of the model its `of` names, as the example is drawn and as a board draws it in a phone's room. A page pins a
 * part by its mark's id and a motion matches two pictures' parts by it, so a change that moves only words, such as a
 * label's break said as a line break, writes drawn.json again and leaves this one as it is. A change that means to
 * rename a part writes it again on its own:
 *
 *   UPDATE_NAMED=1 bun x vitest run test/Drawn.test.ts
 *
 * `test/corpus/phone.json` keeps each example as a still draws it in a phone's room, 390 pixels across, so a change to
 * how a type takes its room (a stack, a form chosen by room) is seen for every example it moves, and
 * `test/corpus/kace.json` keeps kace's own diagrams in effect-diagram/examples, drawn with no room and in the phone's. Each is written again with the first:
 *
 *   UPDATE_DRAWN=1 bun x vitest run test/Drawn.test.ts
 *
 * `test/corpus/rooms.json` keeps each example as a still draws it at 720 pixels across, a page's reading column, and
 * at 600 and 599, each side of the room a phone's forms start under, and `test/corpus/frames.json` as it draws in a
 * video's frames, 1920 by 1080 and 1080 by 1920, so forms chosen by room are seen for every example they move. Each
 * keeps a short hash of the picture with its form and its marks' rows left out (test/digest.ts), and they are
 * recordings of today's drawings, written again on their own:
 *
 *   UPDATE_ROOMS=1 bun x vitest run test/Drawn.test.ts
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { Svg, Type } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { LabelsBank, Ptr, Where } from "effect-diagram/examples"
import { Flowchart } from "effect-diagram/types"
import { renderMermaid } from "./reading.ts"
import { digest } from "./digest.ts"
import { corpus } from "./harness.ts"

type Drawn = Readonly<Record<string, ReadonlyArray<string>>>

const folder = new URL("./corpus/", import.meta.url)
const file = new URL("drawn.json", folder)
const namedFile = new URL("named.json", folder)
const phoneFile = new URL("phone.json", folder)
const kaceFile = new URL("kace.json", folder)
const roomsFile = new URL("rooms.json", folder)
const framesFile = new URL("frames.json", folder)

/** A phone's room across, as a still board draws in it. */
const PHONE = 390
/** The rooms across `rooms.json` draws each example in: a page's reading column, and each side of a phone's 600. */
const ROOMS = [720, 600, 599] as const
/** The frames `frames.json` draws each example in, across and down: a video's, both ways. */
const FRAMES = [[1920, 1080], [1080, 1920]] as const
const ENDING = "-docs.json"

/** The corpus's files, each named for the type its examples are of. */
const names = readdirSync(folder)
  .filter((name) => name.endsWith(ENDING))
  .map((name) => name.slice(0, -ENDING.length))
  .sort()

const hash = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 16)

/**
 * What an example draws as, a hash of its SVG, as a still and as a still in a phone's room, and what it names, a hash
 * of its marks' ids and parts, with a hash of its picture as a still in each of the rooms and frames; or that the
 * library doesn't read it.
 */
const seen = (text: string): Readonly<{ drawn: string; phone: string; named: string; rooms: ReadonlyArray<string>; frames: ReadonlyArray<string> }> => {
  const rendered = renderMermaid(text)
  if (Result.isFailure(rendered)) return { drawn: "unread", phone: "unread", named: "unread", rooms: ROOMS.map(() => "unread"), frames: FRAMES.map(() => "unread") }
  const { svg, picture, type, model } = rendered.success
  const board: Board.Of<unknown> = { type, state: model }
  const phone = Board.drawn(Board.update(Board.init({ id: "named" }), { _tag: "Measured", width: PHONE, sizes: {} }, board)[0], board)
  return {
    drawn: hash(svg),
    phone: hash(Svg.render(Type.still(type, model, { room: PHONE }))),
    named: hash(JSON.stringify([picture, phone].map((each) => each.marks.map((mark) => [mark.id, mark.of])))),
    rooms: ROOMS.map((room) => digest(Type.still(type, model, { room }))),
    frames: FRAMES.map(([room, height]) => digest(Type.still(type, model, { room, height })))
  }
}

const all = names.map((name) => [name, corpus(name).map(seen)] as const)
const now: Drawn = Object.fromEntries(all.map(([name, each]) => [name, each.map((one) => one.drawn)]))
const phoneNow: Drawn = Object.fromEntries(all.map(([name, each]) => [name, each.map((one) => one.phone)]))
const namedNow: Drawn = Object.fromEntries(all.map(([name, each]) => [name, each.map((one) => one.named)]))

/** Each example's hashes in each of the rooms or frames, by the room's name, `720` or `1920x1080`, then by type. */
type Roomed = Readonly<Record<string, Drawn>>

const roomed = (names: ReadonlyArray<string>, of: (one: (typeof all)[number][1][number]) => ReadonlyArray<string>): Roomed =>
  Object.fromEntries(names.map((room, at) => [room, Object.fromEntries(all.map(([name, each]) => [name, each.map((one) => of(one)[at] ?? "")]))]))

const roomsNow = roomed(ROOMS.map(String), (one) => one.rooms)
const framesNow = roomed(FRAMES.map(([room, height]) => `${room}x${height}`), (one) => one.frames)

/** kace's diagrams in effect-diagram/examples, by name. */
const KACE: Readonly<Record<string, Flowchart.Model>> = {
  "labelsBank.links": LabelsBank.links,
  "labelsBank.flowing": LabelsBank.flowing,
  "labelsBank.explained": LabelsBank.explained,
  "ptr.feeds": Ptr.feeds,
  "where.everyRecord": Where.everyRecord
}

/** Each of kace's diagrams as a still draws it with no room and in a phone's room. */
const kaceNow: Drawn = Object.fromEntries(
  Object.entries(KACE).map(([name, model]) => [name, [undefined, PHONE].map((room) => hash(Svg.render(Type.still(Flowchart.type, model, room === undefined ? {} : { room }))))])
)

if (process.env["UPDATE_DRAWN"] === "1") {
  writeFileSync(file, `${JSON.stringify(now, null, 1)}\n`)
  writeFileSync(phoneFile, `${JSON.stringify(phoneNow, null, 1)}\n`)
  writeFileSync(kaceFile, `${JSON.stringify(kaceNow, null, 1)}\n`)
}
if (process.env["UPDATE_NAMED"] === "1") writeFileSync(namedFile, `${JSON.stringify(namedNow, null, 1)}\n`)
if (process.env["UPDATE_ROOMS"] === "1") {
  writeFileSync(roomsFile, `${JSON.stringify(roomsNow, null, 1)}\n`)
  writeFileSync(framesFile, `${JSON.stringify(framesNow, null, 1)}\n`)
}

const kept: Drawn = JSON.parse(readFileSync(file, "utf8"))
const keptPhone: Drawn = JSON.parse(readFileSync(phoneFile, "utf8"))
const keptKace: Drawn = JSON.parse(readFileSync(kaceFile, "utf8"))
const keptNamed: Drawn = JSON.parse(readFileSync(namedFile, "utf8"))
const keptRooms: Roomed = JSON.parse(readFileSync(roomsFile, "utf8"))
const keptFrames: Roomed = JSON.parse(readFileSync(framesFile, "utf8"))

/** Each example of a type whose hash isn't the one kept, by its place. */
const moved = (name: string, hashes: Drawn, before: Drawn): ReadonlyArray<string> =>
  (hashes[name] ?? []).flatMap((hash, index) => (hash === before[name]?.[index] ? [] : [`${name} example ${index}: ${before[name]?.[index] ?? "new"} is now ${hash}`]))

describe("the corpus's drawings", () => {
  it.each(names)("%s draws each example as it did", (name) => {
    expect(moved(name, now, kept)).toEqual([])
  })

  it.each(names)("%s draws each example in a phone's room as it did", (name) => {
    expect(moved(name, phoneNow, keptPhone)).toEqual([])
  })

  it("draws each of kace's diagrams as it did, with no room and in a phone's room", () => {
    expect(Object.keys(kaceNow).flatMap((name) => moved(name, kaceNow, keptKace))).toEqual([])
    expect(Object.keys(keptKace)).toEqual(Object.keys(kaceNow))
  })

  it.each(names)("%s draws each example at 720, 600 and 599 as it did", (name) => {
    expect(Object.keys(roomsNow).flatMap((room) => moved(name, roomsNow[room] ?? {}, keptRooms[room] ?? {}).map((each) => `at ${room}, ${each}`))).toEqual([])
  })

  it.each(names)("%s draws each example in a video's frames, 1920 by 1080 and 1080 by 1920, as it did", (name) => {
    expect(Object.keys(framesNow).flatMap((frame) => moved(name, framesNow[frame] ?? {}, keptFrames[frame] ?? {}).map((each) => `in ${frame}, ${each}`))).toEqual([])
  })

  it.each(names)("%s names each part of each example as it did", (name) => {
    expect(moved(name, namedNow, keptNamed)).toEqual([])
  })

  it("keeps a drawing and the names for each example of the corpus and for nothing else", () => {
    const counts = Object.fromEntries(names.map((name) => [name, corpus(name).length]))
    expect(Object.fromEntries(Object.entries(kept).map(([name, hashes]) => [name, hashes.length]))).toEqual(counts)
    expect(Object.fromEntries(Object.entries(keptPhone).map(([name, hashes]) => [name, hashes.length]))).toEqual(counts)
    expect(Object.fromEntries(Object.entries(keptNamed).map(([name, hashes]) => [name, hashes.length]))).toEqual(counts)
    for (const kept of [keptRooms, keptFrames]) {
      for (const drawn of Object.values(kept)) expect(Object.fromEntries(Object.entries(drawn).map(([name, hashes]) => [name, hashes.length]))).toEqual(counts)
    }
    expect([Object.keys(keptRooms), Object.keys(keptFrames)]).toEqual([Object.keys(roomsNow), Object.keys(framesNow)])
  })

  it("draws and names the same example the same way twice", () => {
    for (const name of names) {
      const again = corpus(name).slice(0, 3).map(seen)
      expect(again.map((one) => one.drawn), name).toEqual((now[name] ?? []).slice(0, 3))
      expect(again.map((one) => one.named), name).toEqual((namedNow[name] ?? []).slice(0, 3))
    }
  })
})
