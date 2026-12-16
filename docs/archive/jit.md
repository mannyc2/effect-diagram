# Schema's JIT against its interpreter: keep the interpreter

specs/07 §2.5 asked whether Effect's Schema JIT compiler (`effect/schema/SchemaJITCompiler`) makes the library's checks
fast enough to switch on in the command: adopt only if the corpus's throughput improves by at least 15% with no
regression. It doesn't. The warm gain is about 13%, under the bar, and the command's own case, one document read in a
fresh process, gets slower, because the JIT writes and compiles each parser the first time it is used.

**Decision: keep the interpreter.** Nothing is wired; no package or app imports the JIT.

## How it was measured

Archived from `bench/jit.md`; the scripts it names (`bench/jit.ts`, `bench/lib/jit-arm.ts`) were deleted in the v2 cleanup. Ran as `bun bench/jit.ts --rounds 11 --warm 5 --runs 21`.

- Effect 4.2.1 has no `SchemaJITCompiler.enable()` switch for everything. It has `SchemaJITCompiler.enable(ast)` for one
  schema, and a side-effect import, `effect/schema/SchemaJITCompiler/enable`, that turns the JIT on for every parser made
  after it. The library makes its decoders when its modules load, so the JIT arm imports `enable` first and loads the
  library after it. Each arm runs in a fresh process: 11 rounds of each, with the order of the two arms flipped every
  round.
- The corpus is `packages/effect-diagram/test/corpus/*-docs.json`: 522 Mermaid texts, all 33 types, all of which read to
  a model.
- Cold rows: the process from spawn to exit; the library loaded; one document's first read (the corpus's first
  flowchart, in a process that has read nothing, which is what `effect-diagram draw file.mmd` does); then the rest of
  the corpus's first read.
- Warm rows: the median of 21 passes after 5 warm-up passes over all 522 models, for `Mermaid.read` (every codec),
  `Data.check(diagram, input)` (the model encoded by its diagram), `Data.salvage(diagram, input, model)` and
  `Patch.apply(diagram)(model, [])` (encode, apply nothing, decode with every check).
- Each figure is the median over the 11 rounds. "Noise" is the wider interquartile spread of the two arms' rounds, as a
  share of the median.
- Answers: every op's results are hashed in each process. The hashes were identical across all 44 processes of both
  arms in each run, so the JIT changes no answer.

## The numbers

The calm run is the one to read: the machine's load average was 16 falling to 14, and noise was 5–15%.

| row                                  | interpreter (ms) | JIT (ms) | change | noise |
| ------------------------------------ | ---------------: | -------: | -----: | ----: |
| cold: process, spawn to exit         |          1487.45 |  1452.25 |  -2.4% |    7% |
| cold: library loaded                 |            92.82 |    95.19 |  +2.6% |   13% |
| cold: one document, the first read   |             3.45 |     5.10 | +47.5% |    9% |
| cold: corpus's first read (after it) |            66.71 |    82.39 | +23.5% |    9% |
| cold: loaded and first read          |           166.86 |   185.95 | +11.4% |   10% |
| warm: check                          |             3.95 |     3.74 |  -5.3% |    5% |
| warm: salvage                        |            13.64 |    12.15 | -11.0% |    8% |
| warm: apply                          |             7.20 |     6.22 | -13.6% |   15% |
| warm: read                           |            20.25 |    20.77 |  +2.6% |    5% |
| warm: check + salvage + apply        |            24.80 |    21.85 | -11.9% |   12% |

Warm throughput of check, salvage and apply: **+13.5%** with the JIT, under the 15% bar. Slower with the JIT, beyond the
noise: all three cold reads. One document's first read takes 1.7 ms more (+48%), and the corpus's first read 16 ms more
(+24%).

## How noisy it was

Four other agents were building and testing on the same 10-core Mac, so the load average ran from 5 to 20. The same
command, run back to back, gave:

| run               | load average | warm throughput | noise on it | cold, one document | verdict             |
| ----------------- | ------------ | --------------: | ----------: | -----------------: | ------------------- |
| calm (above)      | 16 → 14      |          +13.5% |         12% |             +47.5% | keep                |
| busy              | 20 → 16      |          +36.0% |         84% |             +29.5% | keep (inside noise) |
| first, older rule | 10 → 8       |          +16.2% |   73%–132%¹ |                  — | (superseded)        |

¹ The first run measured noise as the full min-to-max range and had no one-document row. Its "adopt" came from a rule
that didn't ask whether the gain cleared the noise, so it doesn't count. In every run the JIT was faster warm and
slower on the first read of each type. Only the size of the warm gain moved with the load. On a quiet machine the warm
gain should be read again before the question comes back.

## What would change the decision

Adopting needs a warm gain of at least 15% that clears its noise, and no cold row slower beyond noise. The command reads
one document per process, so the cold first read is the row that matters most to it, and that is where the JIT loses.
A long-lived process is the only case it could win: the MCP server, or a docs build checking many documents. If that is
measured and the gain clears 15%, the follow-up is one line in that host, outside `packages/`:
`import "effect/schema/SchemaJITCompiler/enable"` as the first import of its entry point, before any library module
loads, said in that host's docs. Do not add a `Diagram.enableJit()`: the JIT is a process-wide
switch, and library packages should not flip it.
