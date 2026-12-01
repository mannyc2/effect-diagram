# effect-diagram's history

What was decided about the library, when, and the measures that settled it. Each plan it was built by has a
section here, about a page long, and the budgets have one of their own.

The plans in full are in git at f57f40e5a, the last commit that holds all three as they ended: the plan of Nov 10
was this file, the redesign of Nov 17 was `REDESIGN.md`, and the rewrite of Nov 23 was `REWRITE.md`, each in
`packages/effect-diagram`. Read one with `git show f57f40e5a:packages/effect-diagram/REWRITE.md`. Comments in the
code cite a plan by its own numbers, such as "REWRITE.md at f57f40e5a, step 5, call 5". `bench/budgets.json` kept a
dated note beside each budget until Nov 30, and the notes in full are in that file at the same commit.

## Nov 10: the plan to ten times the library

On Nov 10, 2026 the library had one model, the graph. It drew on one Foldkit board, and a reader could move
nothing. The plan was written from a full read of Pele 1.13.0, a port of Mermaid that needs no DOM, and dragology
0.2.0, a library of declarative drags. It set out to take the library to every kind of diagram Mermaid draws, to
any JavaScript runtime, and to diagrams a reader can drag. The user approved all of it that day.

Speed set the targets. At 50 nodes, main's layout took 63 ms where Pele took 2.17 ms.

| Measure | Nov 10 | The plan's target |
| --- | --- | --- |
| Kinds of diagram with a model | 1, the graph | all 33 of Mermaid's |
| Layout of a 50-node flow | 63 ms on main | twice Pele's time, about 4 ms |
| Where a drawing can be made | a browser running Foldkit | any JavaScript runtime, as an SVG string, and a command line |
| What a reader can change | nothing | move, reorder, reconnect and scrub |
| Real diagrams the tests draw | three examples and random graphs | the 522 examples from Mermaid's docs |

The plan's seven decisions each took its recommendation. What became of each:

1. **Port Pele's code rather than depend on it.** On Nov 11 the user allowed Pele's own parser only where a
   reader written here couldn't be shorter and lighter. The state type was written to find out: 706 type-checked
   lines where the port was 1,758, and 71,862 bytes gzipped against 74,543, so the state type's port was
   deleted. The readers still ported keep Pele's notice. Pele stayed a dev dependency, the oracle the readers were
   fuzzed against, until Nov 28.
2. **Parity goes to all 33 types.** It does, and the corpus of Mermaid's documented examples holds every type.
3. **The flow layout stays the default, with Pele's layered layout beside it.** Layered became the library's own
   engine on Nov 15. `bench/compare-layered.md` weighs the two.
4. **`lane/diagram` landed first**, on main as 7ff775fe on Nov 10.
5. **Dragging came before flowchart depth**, in a lane of its own.
6. **A repo and an npm package of its own wait**, and that stage asks the user first.
7. **Effect's platform goes at the edges only**: the command line, PNG and the MCP server. The core stays
   synchronous functions over data, so it runs anywhere and inside a page's update.

On Nov 11 the user also accepted architecture and the nine outline types with layouts of their own, ported from
Pele, where the plan had them on shared arrangements. A type moves onto a shared arrangement only when it needs
what that gives.

## Nov 17: the redesign

The review of Nov 17 traced the library's problems to four causes. The flowchart came first, with its own model,
check, board and drag, so pinning, stepping and dragging still worked on flowcharts alone. A type wasn't one
value: five lists had to agree by string. Text had no one way to be read. And the command line and the MCP server
were two programs.

The redesign made a type its model, knowing no format. Formats became values that one `read` takes without naming
any. One board holds a reader's state and rules in the core, and a framework's presenter only draws, listens, runs
the clock and measures. Every type drags, by its Schema. The command line and the MCP server became two faces of
one contract, an `RpcGroup`. Spikes asserted each fact of the old library, and each was turned round in the commit
that fixed it.

The user made decisions 1 to 11 on Nov 18, each as recommended:

| # | Decision |
| --- | --- |
| 1 | The library reads Mermaid, Markdown, and a model as JSON, JSON5, YAML or TOML, each a format value. |
| 2 | `make` stays beside the model, as its constructor. |
| 3 | A derived drag changes order, membership and references on every type, and a number only where the Schema marks it draggable. |
| 4 | The rail becomes the flowchart's own narrow form. In a 390-pixel column 28 of the 33 types keep their words' size, and five shrink. |
| 5 | The public entries change in one cut, with no aliases: `load` and the 33 per-type entries go. |
| 6 | The command line and the MCP server stay in the library. |
| 7 | A byte budget whose measure falls comes down, approved ahead of time. A rise goes to the user. |
| 8 | A board whose page names nothing is a still picture a screen reader can read. |
| 9 | A diagram's text may ask for interactivity, and the page decides. |
| 10 | A second framework is built as a trial once the one board lands. |
| 11 | SVG stays in the core, and `SvgReader` moves to the formats. |

The migration's first fifteen rows landed from Nov 18 to Nov 21. When the one board came, on Nov 20, the Foldkit
board's page fell from 57,716 bytes gzipped to 19,408. On Nov 21 the entries were cut to thirteen, and the root
entry fell from 97.8 kB to 40,539 bytes.

On Nov 21 the user asked for a skill and an eval of it: "f(natural language description) = effect diagram setup."
The skill chooses a diagram's type, how its data is shown, its motion and what a reader may do. The drill grades
each choice apart, with a paid run that asks a model and a free replay that grades the answer. On Nov 22 the lead
took open decisions 12, 13, 15 and 16 by default, on the user's "can we do the effect-diagram drill?". The pilot
round cost $1.72 for 12 runs. The drill lives in `tools/diagram-eval` now. The skill itself was not written.

## Nov 23: the rewrite

The redesign fixed what surrounds a type and left drawing closed. Two measures showed the cost. The library grew
by 2,217 lines where the redesign promised about 1,600 fewer. A first press on the 100-node flowchart drew every
place a part could go, 184 drawings in 293 ms, against a budget of 50 ms. On Nov 23 the user said: "Implement this
as a hard cutover, no legacy fallbacks." Each change replaced the old way in one series of commits, and every
caller moved with it.

The rewrite draws every type through one pipeline of five stages: parts, rules, layout, look and paint, with data
between each. An author changes a drawing with rules and forms written as data. A host chooses its font,
algorithms, icons and limits once, as Context References. A drag and a video's score both walk the model's states.

Its eight steps landed from Nov 23 to Nov 25:

| Step | What it gave |
| --- | --- |
| 1 | Gates first: spikes of the facts to move, the codec laws counted, a corpus diff, and a scan of Effect's conventions |
| 2 | Parts named once by each model's Schema, and one selector of parts |
| 3 | One route for words, one frame, one problems module, and a fix as a JSON Patch |
| 4 | The five stages and the figure, with the pie, the xy chart, the radar and the quadrant chart as presets of one chart grammar |
| 5 | Forms by room, and a host's choices read once by one drawer |
| 6 | Algorithms as values, one module each, and a drag's probes reading the placement in place of a drawing |
| 7 | The score: cues on a timeline, read at any time with no clock |
| 8 | React's `Diagram.of` and Foldkit's `Board.create`, both taking the figure |

Step 6 met the press's budget: a press on a node of the hundred-node flowchart places 185 states and draws none,
in 36 to 39 ms on gpu.

The plan named ten calls the lead made, each of which the user can flip:

1. The core value is one record, the figure: a look plus its type.
2. A host's choices are Context References holding plain values or synchronous functions.
3. The drawer is named as Effect's runtime is: `draw`, `stages` and `fromContext`.
4. Each kind of value takes the shape Effect gives that kind.
5. Responsiveness is one rule over an author's forms: the first that holds and fits.
6. A frame is a pure function of a time in milliseconds.
7. The library leans on Effect wherever it reads, loads, fails or waits.
8. Look keys decode strictly, so a misspelt key fails with the names listed.
9. An edit is a JSON Patch operation, shared by a problem's fix and a cue's change.
10. The command line and the MCP server take their fonts as flags.

Its five decisions were taken as the plan recommended: the charts first; graph positions stay the layered
engine's, with no align or distribute between named nodes; a few pixels of change across about 25 types, behind the
corpus diff; no ELK adapter yet; and the next explainer with a diagram proves the score. From Nov 25 to Nov 26 the
score grew the kit a character is made from, `./score/act`, motion chosen as a drag is, `./score/seek`, and scenes
of tracks, `./score/scene`.

## Nov 26 to Nov 30: one package becomes six

On Nov 26 an Effect UI presenter came beside Foldkit's and React's, and on Nov 27 every sketch moved to Effect UI.

On Nov 28 the perf branch, `lane/effect-diagram-perf`, cut the library down and split it. Its 28 commits removed
about 110,000 lines:

- `spike/` went, its live facts folded into tests (c3abd450b).
- The Foldkit presenter went, its examples, benches and tests moved to Effect UI (8068917ff).
- The site's sprite moved to `apps/web/scripts/sprite`, and the drill to `tools/diagram-eval`.
- The layered algorithm went (9b6ab493d), and so did Pele as a dev dependency (c52ad9839).
- The presenters, the PNG writer, and the command line with its MCP server became packages of their own (f762dd4a5).
- The flow's layout became two to four times faster: about 5 ms at 200 random nodes, where it took 17 (47612b6a8).

On Nov 30 `lane/diagram-land` merged the branch with main (7377d050e) and put back what the split had dropped,
by two rules of the user's. First, effect-diagram is a library for callers outside kace, on any framework, so its
presenters stay plural. Second, layered stays, as a layout primitive. So:

- Foldkit's presenter is `@effect-diagram/foldkit`: its manifest first (8f598cd24), then its source, examples, tests
  and byte fixtures, ported from main onto the split core (8337f7ce6), with its rows in the bytes gate (0dcd410da).
- Layered is back at `effect-diagram/layered` (3093d86cf). It now takes about 6 times the flow's time, where it took
  2.6 times before the flow was made faster (9656e6618).
- The bytes gate holds the presenters' boards again, each built from a fixture in its own package (8f18ea517).
- The perf branch had folded two of the four spike checks into tests: the press's count, in `test/BoardDrag.test.ts`,
  and what a layered page ships, in `test/bytes.test.ts`. The other two, a type's narrow forms and a phone's words,
  run again as `test/Narrow.test.ts` and `test/Phone.test.ts` (3046ad418).
- A published copy of the core ships `examples/` and `lint/`, and `check-diagrams` is the cli's script (6da5b7148).

## Dec 1: one presenter, and a package on npm

On Dec 1 the user took back the first of those rules: "we dont need foldkit tbh. react probably odnt either. just
effect/ui." So `@effect-diagram/foldkit` and `@effect-diagram/react` went, on `lane/diagram-npm`, with their rows in
the bytes gate, their gates in `bun run check`, and every sketch's use of them. `effect-diagram/ui` is the one
presenter. The board is still data in the core with no framework in it, and the site draws nothing differently.
Layered stays: asked what it was, the user was told it's a second way to place a flowchart, at its own entry, and
nothing showed a reason to drop it.

The same day the user asked for effect-diagram "as a standalone thing, publsihed on npm, and then we can use it like
that": one package, `effect-diagram`, with the presenter, the PNG writer and the command line as its subpaths, cut
from this repo with its history.

## The budgets

Each byte budget is an entry's gzipped measure and five percent over, rounded up. The rules for moving one came
in this order:

| Date | Rule |
| --- | --- |
| Nov 11 | The user set each budget at its entry's measure that day, at 994a3d0d, and five percent over. A budget then changed only in a commit that quoted the user's yes. |
| Nov 12 | The heap budgets were set at about three times the most that 50 runs read. |
| Nov 18 | Decision 7 of the redesign approved every fall ahead of time: a budget whose measure falls comes down to it and five percent over. |
| Nov 20 | The user said "please stop asking questions though as it stalls progress". Since then a rise that is the cost of a step is the lane's to make, in a commit of the budgets alone before the step's, saying what the step costs part by part. |
| Nov 30 | The presenters' rows came back at their measures, Foldkit's among them, and layered's at its measure, as the lead set them. |
| Dec 1 | React's and Foldkit's rows went with their packages. |
| Dec 1 | Cut out as one package, the static board's row came back at its measure: the same code, minified to the byte, in another order. |

Each budget today, and the move that last set it:

| Entry | Budget | Set |
| --- | --- | --- |
| `.` | 47,830 | Nov 25: a mark's layer, set from its part's Schema |
| `./board` | 21,873 | Nov 24: fell when the flowchart's ladder gave way to its forms |
| `./browser` | 3,657 | Nov 28: the browser's streams, an entry of their own |
| `./layered` | 24,946 | Nov 30: back on the split core at its measure, 24,939, then 7 bytes more gzipped, 15 fewer minified, when the Mermaid reader's one `Unread` (DG-7) changed `Problem.ts` |
| `./board.css` | 1,515 | Nov 21: the rules that march a line's dashes |
| `./drag` | 43,180 | Nov 26: the one engine, on the user's "1 agree with both" |
| `./score` | 23,278 | Nov 25: camera set-ups and the Cut cue |
| `./score/review` | 34,099 | Nov 25: sheets of looks and of states |
| `./score/act` | 11,684 | Nov 25: `Act.pose` and `Engine.first` |
| `./score/seek` | 23,153 | Nov 26: the looks a plan plays |
| `./score/scene` | 46,812 | Nov 26: `Score.extend`, one cue folded onto a timeline |
| `./formats` | 42,879 | Nov 24: a look written beside a model, under `look` |
| `./types` | 253,751 | Nov 24: fell after step 3's route for words |
| `./mermaid` | 367,065 | Nov 21: fell when the entries were cut |
| `./mermaid, lazy` | 22,071 | Nov 24: fell at step 5's end |
| `./ui` | 24,284 | Nov 30: its measure, from its own package's fixture |
| `./ui, static board` | 15,560 | Dec 1: its measure in the one package, 9 bytes more gzipped and the same 39,297 minified, its modules in another order once their paths moved |

Until Nov 28 layout time was held beside Pele: a size passed when its median was at most twice Pele's, the two
measured in turn on one machine. With Pele gone, a size passes when its median is at most twice the plan's figure
for a quiet machine. A drag's start and step budgets are the plan's own milliseconds. They joined the bench gate on
Nov 11, when the slowest start measured 4.2 ms and the slowest step 0.09 ms.
