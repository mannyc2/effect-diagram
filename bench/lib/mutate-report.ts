/**
 * What `bun run mutate` (bench/mutate.ts) reports: each package's tally and score, as a table and as one JSON run
 * with every mutant's outcome. A score counts killed and timed-out mutants over every mutant but errors, so a mutant no
 * test runs counts against it; the covered score leaves those out too. Each score has its 95% Wilson interval, since
 * a sample's score is an estimate.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { mdTable } from "./md.ts"
import type { Mutant } from "./mutants.ts"
import type { Outcome, Status } from "./mutate-run.ts"

/** One mutant run: the package it was made of, the mutant and what became of it. */
export interface Result extends Outcome {
  readonly pkg: string
  readonly mutant: Mutant
}

/** A package's tally. */
export interface Tally {
  readonly pkg: string
  /** How many mutants its source has, and how many were run. */
  readonly mutants: number
  readonly sample: number
  readonly killed: number
  readonly survived: number
  readonly timeout: number
  readonly noTest: number
  readonly error: number
  /** Killed and timed-out over all but errors; then without the mutants no test runs. Null with nothing to count. */
  readonly score: number | null
  readonly coveredScore: number | null
  /** The score's 95% Wilson interval. */
  readonly interval: readonly [number, number] | null
  /** Its runs' time added up, in ms: its share of the workers' time. */
  readonly workerMs: number
}

const count = (results: ReadonlyArray<Result>, status: Status): number =>
  Array.length(Array.filter(results, (r) => r.status === status))

/** The 95% Wilson interval of `hits` out of `n`. */
export const wilson = (hits: number, n: number): readonly [number, number] | null => {
  if (n === 0) return null
  const z = 1.96
  const p = hits / n
  const centre = (p + z * z / (2 * n)) / (1 + z * z / n)
  const half = (z / (1 + z * z / n)) * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
  return [Math.max(0, centre - half), Math.min(1, centre + half)]
}

/** A package's tally from its results. */
export const tally = (pkg: string, mutants: number, results: ReadonlyArray<Result>): Tally => {
  const [killed, survived, timeout, noTest, error] = Array.map(
    ["killed", "survived", "timeout", "no-test", "error"] as const,
    (status) => count(results, status)
  ) as unknown as readonly [number, number, number, number, number]
  const detected = killed + timeout
  const all = detected + survived + noTest
  const covered = detected + survived
  return {
    pkg,
    mutants,
    sample: results.length,
    killed,
    survived,
    timeout,
    noTest,
    error,
    score: Option.getOrNull(Number.divide(detected, all)),
    coveredScore: Option.getOrNull(Number.divide(detected, covered)),
    interval: wilson(detected, all),
    workerMs: Number.sumAll(Array.map(results, (r) => r.ms))
  }
}

const percent = (x: number | null): string => x === null ? "n/a" : `${(100 * x).toFixed(0)}%`

/** The tallies as a markdown table. */
export const table = (tallies: ReadonlyArray<Tally>): string =>
  mdTable(
    [
      "package",
      "mutants",
      "sample",
      "killed",
      "survived",
      "timeout",
      "no test",
      "error",
      "score",
      "95% CI",
      "covered",
      "worker min"
    ],
    Array.map(tallies, (t) => [
      t.pkg,
      `${t.mutants}`,
      `${t.sample}`,
      `${t.killed}`,
      `${t.survived}`,
      `${t.timeout}`,
      `${t.noTest}`,
      `${t.error}`,
      percent(t.score),
      t.interval === null ? "n/a" : `${percent(t.interval[0])}–${percent(t.interval[1])}`,
      percent(t.coveredScore),
      (t.workerMs / 60_000).toFixed(1)
    ])
  )

/** A survivor on one line: where, which operator, and what it changed. */
export const survivorLine = (r: Result): string =>
  `${r.mutant.file}:${r.mutant.line}:${r.mutant.column} ${r.mutant.operator} ` +
  `${String.slice(String.replaceAll(r.mutant.original, "\n", " "), 0, 50)} → ${r.mutant.replacement || "(removed)"}` +
  (r.status === "no-test" ? " (no test runs it)" : ` (${r.tests} test files)`)
