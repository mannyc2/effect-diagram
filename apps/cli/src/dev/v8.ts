/**
 * V8's profiles as the dev tools read them: a CPU profile (`.cpuprofile`) and a sampling heap profile (`.heapprofile`).
 * JavaScriptCore's are read into the same two (`./jsc.ts`), and `./profiles.ts` summarizes either.
 */
import * as Schema from "effect/Schema"

/** A function on a stack: its name, its file, and the line it begins at, counted from 0 (-1 for none). */
export const CallFrame = Schema.Struct({
  functionName: Schema.String,
  url: Schema.String,
  lineNumber: Schema.Finite
})

/** A V8 CPU profile: the call tree as nodes by id, the node each sample was taken in, and the time between samples. */
export const CpuProfile = Schema.Struct({
  nodes: Schema.Array(Schema.Struct({
    id: Schema.Finite,
    callFrame: CallFrame,
    hitCount: Schema.optionalKey(Schema.Finite),
    children: Schema.optionalKey(Schema.Array(Schema.Finite))
  })),
  /** Microseconds, as `timeDeltas` are. */
  startTime: Schema.Finite,
  endTime: Schema.Finite,
  samples: Schema.optionalKey(Schema.Array(Schema.Finite)),
  timeDeltas: Schema.optionalKey(Schema.Array(Schema.Finite)),
  /** `jsc` for one JavaScriptCore took, whose clock is not the one a bundle's clock anchor is read by. */
  engine: Schema.optionalKey(Schema.Literal("jsc"))
})
export type CpuProfile = typeof CpuProfile.Type

/** A frame of a heap profile's call tree: the bytes sampled as allocated in it, and the frames it called. */
export interface HeapNode {
  readonly callFrame: typeof CallFrame.Type
  readonly selfSize: number
  readonly children: ReadonlyArray<HeapNode>
}
export const HeapNode: Schema.Codec<HeapNode> = Schema.Struct({
  callFrame: CallFrame,
  selfSize: Schema.Finite,
  children: Schema.Array(Schema.suspend((): Schema.Codec<HeapNode> => HeapNode))
})

/** An allocation sampled: when (µs, by the profiler's clock), how many bytes, and the function that made it. */
export const Allocation = Schema.Struct({ at: Schema.Finite, bytes: Schema.Finite, callFrame: CallFrame })
export type Allocation = typeof Allocation.Type

/**
 * V8's sampling heap profile (`node --heap-prof`): the call tree, each frame with the bytes sampled as allocated in it.
 * V8 says not when it was; a JSC one whose samples have times holds them in `allocations`.
 */
export const HeapSampling = Schema.Struct({
  head: HeapNode,
  allocations: Schema.optionalKey(Schema.Array(Allocation)),
  engine: Schema.optionalKey(Schema.Literal("jsc"))
})
export type HeapSampling = typeof HeapSampling.Type
