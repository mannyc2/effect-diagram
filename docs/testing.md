# Testing

What a test of this repository must do, where it lives, and how to tell whether a package's tests are good. How a test
runs its Effects is PAT-09 of [patterns.md](patterns.md); what it may import is LAY-04 of [layout.md](layout.md).

## What a test must do

A test earns its place when:

1. It states a behaviour someone relies on: a user, a golden program, or a spec MUST.
2. Its expected answer doesn't come from the code under test. The answer is worked by hand, a closed form, or an
   independent oracle. A helper shared with the code (like `Color.ratio` in both the guard and its law) doesn't count,
   and neither does a counter the code reports about itself.
3. Its generators reach the hard cases: degenerate, extreme, coalesced, interrupted, scope closed mid-flight.
4. It is shown to fail on broken code: every law ships planted mutants that it must reject.

And it is written so that a failure explains itself:

- One test, one behaviour, and the title says it: what holds, and when. A title with "and" in it is often two tests.
- A table of cases gives each case a name, and the name is in the failure: one `it` a case, or the case's name as the
  second argument of `expect`.
- Fixtures shared by a few tests stand above them. A fixture that every test of a package needs is in its `fixtures.ts`.
- A fix comes with a test that fails without it.
- A law that checked nothing fails. Zero cases, zero edits or zero moves is a failure, not a pass.
- A law is shown to fail on what is not a number too: `!(d < bound)` refuses `NaN`, `d > bound` lets it pass.
- A generator is asked for ordinary values. `Schema.Finite` between two bounds that hold 0 between them draws numbers near
  0, or a bound itself, nearly always: draw a whole number and scale it, as `between` in morph's `laws.test.ts` does.
- A spec box is ticked only with a link to the law or golden test that proves it.

## Where a test lives

| Where                                                 | What                                                                                                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/<group>/test/<Module>.test.ts`              | the group's own tests, named after the module or the behaviour                                                                              |
| `packages/<group>/test/<name>.type.test.ts`           | what must not compile, and what is inferred                                                                                                 |
| `packages/effect-diagram/test`                        | what needs the whole library: golden programs, the laws on all types, the architecture; and the tests of the groups that have not moved yet |
| `packages/effect-diagram/test/laws/mutants-*.test.ts` | each published law fails on the fault it speaks for                                                                                         |
| `apps/docs/test`                                      | every example is read, checked and drawn, and its drawing compared with the recorded one                                                    |

A group's own tests are one vitest project, `packages`. While you work on one group, run its tests alone:

```sh
bun run test --project packages packages/morph/test/
```

They import the group and the groups under it by name, mock no module, and carry no milestone in a file's name. The layer
check (`packages/effect-diagram/test/architecture/layers.test.ts`) holds them to that, so a rewrite that changes no
behaviour changes no test. The folder has a `tsconfig.json` like morph's: without one nothing type-checks it, and the
layer check says so.

## How a drawing is tested

- **By relations.** A label is inside its box, two columns are as wide as each other, a line ends on its node. Find a mark
  by its `part` and `role`, never by the end of its id, and compare marks with each other, never with a number of pixels.
- **By the recorded examples.** The docs' tests hold the text of every example's drawing at 390 and 1440 px
  (`apps/docs/test/snapshots`), every mark with its place. A change of a drawing shows there as a difference to read:
  `bun run test --project docs -u` records it, and the review reads it. There is no second set of recorded drawings.
- **By numbers worked out by hand** only where a function gives a number: a curve, a date, a scale.

## Are the tests good?

Three measures, each with a command:

| Measure                                                             | Bar                                                                  |
| ------------------------------------------------------------------- | -------------------------------------------------------------------- |
| of the faults planted in a package, how many its own tests catch    | 70% or more; at most 3% where no test runs the code                  |
| how long a package's own tests take                                 | under 4 s (in `types`, one type's); under 8 s for `board` and `drag` |
| how much of a test a rewrite that changes no behaviour has to touch | nothing                                                              |

```sh
bun run mutate morph --tests packages/morph/test/ --sample 120 --seed 7 --out /tmp/morph.json
```

plants 120 faults, one at a time (a `<` for a `<=`, a `0` for a `1`, a branch never taken), and lists those that no test
caught. All of them is no aim: about one in six can't be noticed from outside (a loop's extra round that adds nothing, a
hash's seed). Read the list, and write a test for each one a caller could notice. The same `--seed` plants the same faults,
so the lists of two sets of tests (`results` in the file `--out` names) can be compared one by one.

Run it on a quiet machine. A test that reads a clock, or takes longer than it is given, fails for the machine's sake, and
counts as a catch: a busy one gives a higher number than the tests deserve.

## Moving a group's tests

A group's tests move out of `packages/effect-diagram/test` one group at a time:

1. Port what the old files check, module by module, one behaviour a test, against what is worked out by hand or by a
   closed form.
2. Plant the same faults for the old files and for the new ones (`--tests` names each, with one `--seed`), and compare
   the two lists. A fault only the old files catch is a check that was left behind.
3. Fill the gaps a caller could notice.
4. Delete the old files when no fault is caught by them alone.

`packages/morph/test` is the first that moved, and the one to copy: `Options.test.ts` for tests of what a caller chooses,
`laws.test.ts` for laws that are shown to fail.

## What is not a test here

- **Time.** A test reads no clock: a busy machine makes it fail. How fast something is belongs to `bun run micro`, the
  yardstick (`bun bench/measure.ts`) and its budgets.
- **Long random runs.** The gate keeps seed 1, so a run can be repeated. `bun run soak` runs the laws over many seeds.
