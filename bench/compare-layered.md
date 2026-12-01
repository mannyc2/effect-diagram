# Flow against layered

MAP.md's decision 3: the default arrangement is the one that wins on checks, crossings and time over the
corpus, and on the user's eye on kace's own flows. This page is the first three. `bun bench/compare-layered.ts`
writes it. The corpus is the 114 flowchart examples of Mermaid's docs that Pele 1.13.0 keeps; Mermaid.Flowchart
reads 114 of them, and the 0 it doesn't are left out. Both arrangements draw every box at the size its
layout gives, with the diagram's own direction and lines, and are held to Check.scene. Crossings are the pairs
of lines that cross in the drawing. Time is the median of runs of Arrange.draw taken in turn. The small set is
1000 of graphs.ts's small grouped graphs, drawn as the flow's property tests draw them; it has totals and no table.

## Recommendation

Keep the flow as the default, and offer layered as its own entry point, `effect-diagram/layered`. First written
from the run of Nov 15, after layered's engine became effect-diagram's own, in src/internal/layout/layered, where
it was a port of Pele's; its numbers are the run of Nov 30 on gpu, when layered came back to the core, its
engine as it was, after the flow's layout was made two to four times faster.

- Checks are a tie. Both draw every input here with nothing for Check.scene to find, the small graphs too. Down
  the page, a titled group's title takes a place of its own, first in the group's first rank, as the flow's
  header vertex does; a label takes 8 more along the line; and a line runs to the edge of its rank before it
  turns, so it clears a taller box beside its own. The property tests' own graphs still find about one in
  60,000 that layered draws down the page with a short line, where the flow found none (Nov 15's runs).
- Crossings lean layered. It crosses less on the small grouped graphs (217 to 884: fewer on 288 of them, more
  on 10), on every random graph from 20 nodes (2,069 to 2,547), on wide (11 to 228) and on nested (378 to 464).
  The flow crosses less on deep (37 to 71) and, narrowly, on dense.
- Room is mixed. Layered's plane is a median 0.95 times the flow's on the random graphs and 1.91 times on the
  stress graphs, where it is about twice the flow's on dense, wide and nested and smaller on deep and labelled.
- Time leans flow, by more than it did. Layered takes about what it took before the flow was made faster, as
  the code of then reads on the same machine the same day (45 to 50 ms at 200 random nodes, both), and the flow
  a quarter to a half of what it took (about 5 ms, where it took 17), so layered is a median about 6 times the
  flow's time on the random graphs and 4 times on the stress graphs, where it was 2.6 and 1.3. Where a layout's
  lines cross, it draws up to three and keeps the one that crosses least. Every stress graph draws in under
  50 ms, where the bench allows the flow 1,000.
- Layered leaves out lanes (it warns) and wrapping, which kace's own pages use. As the default it would add
  about 15 kB gzipped to the main entry point, which is 47 kB today.

What would change this: the user's eye on kace's own flows drawn both ways, which this page can't give, and the
small graphs where layered crosses less. Those 288 point at the flow's ordering inside groups, and fixing that
there may be worth more than switching.

## Totals

Each cell is flow / layered. Crossings won is the count of inputs where flow has fewer / the same / layered has
fewer. Area and time are the median, over the inputs, of layered's over flow's.

| Set | Inputs | Drawn | With a problem | Problems | Crossings | Crossings won | Area, layered ÷ flow | Time, layered ÷ flow |
| --- | --: | --: | --: | --: | --: | --: | --: | --: |
| corpus | 114 | 110 / 110 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 110 / 0 | 0.95 | 1.61 |
| examples | 4 | 4 / 4 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 4 / 0 | 0.98 | 2.04 |
| random | 5 | 5 / 5 | 0 / 0 | 0 / 0 | 2547 / 2069 | 0 / 1 / 4 | 0.95 | 6.21 |
| stress | 5 | 5 / 5 | 0 / 0 | 0 / 0 | 11389 / 11145 | 2 / 1 / 2 | 1.91 | 4.31 |
| small | 1000 | 1000 / 1000 | 0 / 0 | 0 / 0 | 884 / 217 | 10 / 702 / 288 | 1.00 | 2.02 |

Problems by code, flow: none.

Problems by code, layered: none.

## Every input

### corpus

| Input | Nodes | Edges | Flow: problems | crossings | area (Mpx²) | ms | Layered: problems | crossings | area (Mpx²) | ms |
| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| 0: Node | 1 | 0 | 0 | 0 | 0.03 | 0.05 | 0 | 0 | 0.03 | 0.07 |
| 1: Node with text | 1 | 0 | 0 | 0 | 0.03 | 0.04 | 0 | 0 | 0.03 | 0.06 |
| 2: flowchart LR | 1 | 0 | 0 | 0 | 0.03 | 0.04 | 0 | 0 | 0.03 | 0.05 |
| 3: config: | 2 | 1 | 0 | 0 | 0.05 | 0.08 | 0 | 0 | 0.05 | 0.12 |
| 4: flowchart TD | 2 | 1 | 0 | 0 | 0.05 | 0.07 | 0 | 0 | 0.05 | 0.09 |
| 5: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.05 | 0 | 0 | 0.05 | 0.07 |
| 6: flowchart LR | 6 | 6 | 0 | 0 | 0.36 | 0.28 | 0 | 0 | 0.35 | 0.55 |
| 7: config: | 6 | 6 | 0 | 0 | 0.36 | 0.20 | 0 | 0 | 0.35 | 0.40 |
| 8: flowchart LR | 1 | 0 | 0 | 0 | 0.03 | 0.02 | 0 | 0 | 0.03 | 0.02 |
| 9: flowchart LR | 1 | 0 | 0 | 0 | 0.03 | 0.02 | 0 | 0 | 0.03 | 0.03 |
| 10: flowchart LR | 1 | 0 | 0 | 0 | 0.03 | 0.02 | 0 | 0 | 0.03 | 0.03 |
| 11: flowchart LR | 1 | 0 | 0 | 0 | 0.03 | 0.02 | 0 | 0 | 0.03 | 0.03 |
| 12: flowchart LR | 1 | 0 | 0 | 0 | 0.05 | 0.03 | 0 | 0 | 0.03 | 0.03 |
| 13: flowchart LR | 1 | 0 | 0 | 0 | 0.03 | 0.02 | 0 | 0 | 0.03 | 0.03 |
| 14: flowchart LR | 1 | 0 | 0 | 0 | 0.06 | 0.02 | 0 | 0 | 0.03 | 0.03 |
| 15: flowchart LR | 1 | 0 | 0 | 0 | 0.03 | 0.02 | 0 | 0 | 0.03 | 0.03 |
| 16: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.02 | 0 | 0 | 0.03 | 0.03 |
| 17: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.02 | 0 | 0 | 0.03 | 0.02 |
| 18: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.02 | 0 | 0 | 0.03 | 0.02 |
| 19: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 20: flowchart TD | 1 | 0 | 0 | 0 | 0.06 | 0.02 | 0 | 0 | 0.03 | 0.02 |
| 21: flowchart RL | 5 | 0 | 0 | 0 | 0.18 | 0.04 | 0 | 0 | 0.12 | 0.05 |
| 22: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 23: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 24: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 25: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 26: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.02 | 0 | 0 | 0.03 | 0.02 |
| 27: flowchart TD | 1 | 0 | 0 | 0 | 0.05 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 28: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 29: flowchart TD | 1 | 0 | 0 | 0 | 0.06 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 30: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 31: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.02 | 0 | 0 | 0.03 | 0.02 |
| 32: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 33: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.01 |
| 34: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 35: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 36: flowchart TD | 1 | 0 | 0 | 0 | 0.06 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 37: flowchart TD | 1 | 0 | 0 | 0 | 0.02 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 38: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.01 |
| 39: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 40: flowchart TD | 1 | 0 | 0 | 0 | 0.01 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 41: flowchart TD | 1 | 0 | 0 | 0 | 0.01 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 42: flowchart TD | 1 | 0 | 0 | 0 | 0.01 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 43: flowchart TD | 1 | 0 | 0 | 0 | 0.01 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 44: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 45: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 46: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 47: flowchart TD | 1 | 0 | 0 | 0 | 0.01 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 48: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 49: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 50: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 51: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 52: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 53: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 54: flowchart TD | 1 | 0 | 0 | 0 | 0.05 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 55: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 56: flowchart TD | 1 | 0 | 0 | 0 | 0.01 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 57: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 58: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.01 |
| 59: flowchart TD | 1 | 0 | 0 | 0 | 0.05 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 60: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 61: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 62: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 63: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 64: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 65: flowchart TD | 1 | 0 | 0 | 0 | 0.01 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 66: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.02 |
| 67: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.01 |
| 68: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.01 |
| 69: flowchart TD | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.01 |
| 70: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.02 | 0 | 0 | 0.05 | 0.04 |
| 71: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.03 | 0 | 0 | 0.05 | 0.04 |
| 72: flowchart LR | 2 | 1 | 0 | 0 | 0.07 | 0.04 | 0 | 0 | 0.06 | 0.07 |
| 73: flowchart LR | 2 | 1 | 0 | 0 | 0.07 | 0.04 | 0 | 0 | 0.06 | 0.06 |
| 74: flowchart LR | 2 | 1 | 0 | 0 | 0.06 | 0.03 | 0 | 0 | 0.06 | 0.06 |
| 75: flowchart LR | 2 | 1 | 0 | 0 | 0.06 | 0.03 | 0 | 0 | 0.06 | 0.06 |
| 76: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.02 | 0 | 0 | 0.05 | 0.04 |
| 77: flowchart LR | 2 | 1 | 0 | 0 | 0.06 | 0.03 | 0 | 0 | 0.06 | 0.06 |
| 78: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.02 | 0 | 0 | 0.05 | 0.04 |
| 79: flowchart LR | 2 | 1 | 0 | 0 | 0.06 | 0.03 | 0 | 0 | 0.06 | 0.06 |
| 80: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.02 | 0 | 0 | 0.05 | 0.03 |
| 81: flowchart LR | 3 | 2 | 0 | 0 | 0.10 | 0.03 | 0 | 0 | 0.09 | 0.07 |
| 82: flowchart LR | 4 | 4 | 0 | 0 | 0.13 | 0.04 | 0 | 0 | 0.13 | 0.10 |
| 83: flowchart TB | 4 | 4 | 0 | 0 | 0.10 | 0.05 | 0 | 0 | 0.12 | 0.13 |
| 84: flowchart TB | 4 | 4 | 0 | 0 | 0.10 | 0.05 | 0 | 0 | 0.12 | 0.12 |
| 85: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.03 | 0 | 0 | 0.05 | 0.05 |
| 86: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.03 | 0 | 0 | 0.05 | 0.05 |
| 87: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.03 | 0 | 0 | 0.05 | 0.05 |
| 88: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.03 | 0 | 0 | 0.05 | 0.05 |
| 89: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.02 | 0 | 0 | 0.05 | 0.04 |
| 90: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.02 | 0 | 0 | 0.05 | 0.04 |
| 91: flowchart LR | 4 | 3 | 0 | 0 | 0.10 | 0.03 | 0 | 0 | 0.10 | 0.06 |
| 92: flowchart TD | 5 | 5 | 0 | 0 | 0.28 | 0.07 | 0 | 0 | 0.22 | 0.17 |
| 93: flowchart TD | 5 | 5 | 0 | 0 | 0.28 | 0.06 | 0 | 0 | 0.22 | 0.14 |
| 94: flowchart LR | 1 | 0 | 0 | 0 | 0.03 | 0.01 | 0 | 0 | 0.03 | 0.01 |
| 95: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.02 | 0 | 0 | 0.05 | 0.04 |
| 96: flowchart TB | 6 | 4 | 0 | 0 | 0.32 | 0.12 | 0 | 0 | 0.36 | 0.24 |
| 97: flowchart TB | 3 | 2 | 0 | 0 | 0.15 | 0.08 | 0 | 0 | 0.20 | 0.14 |
| 98: flowchart TB | 6 | 7 | fails: missing-node, missing-node, missing-node, missing-node, missing-node |  |  |  | fails: missing-node, missing-node, missing-node, missing-node, missing-node |  |  |  |
| 99: flowchart LR | 6 | 5 | fails: missing-node, missing-node, missing-node, missing-node |  |  |  | fails: missing-node, missing-node, missing-node, missing-node |  |  |  |
| 100: flowchart LR | 5 | 4 | fails: missing-node |  |  |  | fails: missing-node |  |  |  |
| 101: flowchart TD | 5 | 4 | fails: missing-node, missing-node |  |  |  | fails: missing-node, missing-node |  |  |  |
| 102: config: | 4 | 2 | 0 | 0 | 0.20 | 0.11 | 0 | 0 | 0.19 | 0.15 |
| 103: flowchart LR | 4 | 3 | 0 | 0 | 0.10 | 0.03 | 0 | 0 | 0.10 | 0.06 |
| 104: flowchart LR | 5 | 4 | 0 | 0 | 0.13 | 0.04 | 0 | 0 | 0.13 | 0.07 |
| 105: flowchart LR | 3 | 2 | 0 | 0 | 0.10 | 0.04 | 0 | 0 | 0.09 | 0.07 |
| 106: flowchart LR | 3 | 2 | 0 | 0 | 0.09 | 0.04 | 0 | 0 | 0.09 | 0.07 |
| 107: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.02 | 0 | 0 | 0.05 | 0.04 |
| 108: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.02 | 0 | 0 | 0.05 | 0.03 |
| 109: flowchart LR | 3 | 2 | 0 | 0 | 0.09 | 0.03 | 0 | 0 | 0.09 | 0.07 |
| 110: flowchart LR | 2 | 1 | 0 | 0 | 0.05 | 0.02 | 0 | 0 | 0.05 | 0.03 |
| 111: flowchart TD | 4 | 3 | 0 | 0 | 0.14 | 0.04 | 0 | 0 | 0.14 | 0.08 |
| 112: flowchart TD | 2 | 1 | 0 | 0 | 0.05 | 0.02 | 0 | 0 | 0.05 | 0.04 |
| 113: flowchart LR | 5 | 4 | 0 | 0 | 0.28 | 0.06 | 0 | 0 | 0.20 | 0.12 |

### examples

| Input | Nodes | Edges | Flow: problems | crossings | area (Mpx²) | ms | Layered: problems | crossings | area (Mpx²) | ms |
| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| labelsBank.flowing | 8 | 7 | 0 | 0 | 0.40 | 0.15 | 0 | 0 | 0.48 | 0.29 |
| guide.counterfeit | 4 | 4 | 0 | 0 | 0.17 | 0.07 | 0 | 0 | 0.15 | 0.14 |
| guide.lanes | 4 | 4 | 0 | 0 | 0.20 | 0.08 | 0 | 0 | 0.13 | 0.11 |
| guide.ship | 8 | 7 | 0 | 0 | 0.29 | 0.08 | 0 | 0 | 0.29 | 0.17 |

### random

| Input | Nodes | Edges | Flow: problems | crossings | area (Mpx²) | ms | Layered: problems | crossings | area (Mpx²) | ms |
| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| 8 nodes | 8 | 11 | 0 | 0 | 0.31 | 0.09 | 0 | 0 | 0.33 | 0.28 |
| 20 nodes | 20 | 29 | 0 | 13 | 1.89 | 0.51 | 0 | 12 | 1.48 | 2.90 |
| 50 nodes | 50 | 68 | 0 | 81 | 4.85 | 1.45 | 0 | 67 | 4.61 | 9.00 |
| 100 nodes | 100 | 134 | 0 | 568 | 11.29 | 2.48 | 0 | 449 | 11.32 | 16.1 |
| 200 nodes | 200 | 265 | 0 | 1885 | 48.19 | 5.06 | 0 | 1541 | 31.77 | 47.1 |

### stress

| Input | Nodes | Edges | Flow: problems | crossings | area (Mpx²) | ms | Layered: problems | crossings | area (Mpx²) | ms |
| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| dense | 40 | 388 | 0 | 10660 | 21.47 | 4.81 | 0 | 10685 | 41.10 | 15.1 |
| deep | 300 | 411 | 0 | 37 | 51.83 | 3.00 | 0 | 71 | 34.39 | 12.9 |
| wide | 152 | 337 | 0 | 228 | 15.66 | 1.45 | 0 | 11 | 34.14 | 6.38 |
| nested | 80 | 122 | 0 | 464 | 20.43 | 3.48 | 0 | 378 | 40.87 | 32.4 |
| labelled | 120 | 119 | 0 | 0 | 14.97 | 0.67 | 0 | 0 | 11.97 | 1.78 |

