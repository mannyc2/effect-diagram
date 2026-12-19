/**
 * Several diagrams drawn by one command, a few at once. Their turns go round by size (`PartitionedSemaphore`), so
 * small diagrams named after many large ones are drawn among them, not once the last large one is done.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as PartitionedSemaphore from "effect/PartitionedSemaphore"

/** The most diagrams drawn at once: each holds its drawing in memory. */
const AT_ONCE = 4

/** A file's size class, its number of digits in bytes; one that cannot be read is smallest, and soon said. */
const laneOf = /*#__PURE__*/ Effect.fnUntraced(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  return yield* fs.stat(file).pipe(Effect.map((info) => `${info.size}`.length), Effect.orElseSucceed(() => 0))
})

/**
 * `run` on each of `files`, `AT_ONCE` at a time, its results in the files' order. A run holds one permit, never more
 * than there are, and the permit it lets go goes to the next size class with a file waiting.
 */
export const fairly = /*#__PURE__*/ Effect.fnUntraced(function*<A, E, R>(
  files: Array.NonEmptyReadonlyArray<string>,
  run: (file: string) => Effect.Effect<A, E, R>
) {
  if (files.length === 1) return [yield* run(files[0])]
  // Sizes first, so the files wait in their order.
  const sized = yield* Effect.forEach(files, (file) => Effect.map(laneOf(file), (lane) => ({ file, lane })), {
    concurrency: AT_ONCE
  })
  const turns = yield* PartitionedSemaphore.make<number>({ permits: Math.min(AT_ONCE, files.length) })
  return yield* Effect.forEach(
    sized,
    ({ file, lane }) => PartitionedSemaphore.withPermit(turns, lane, run(file)),
    { concurrency: files.length }
  )
})
