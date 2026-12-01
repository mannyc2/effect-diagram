import type { Diagram } from "../../model/Diagram.ts"

// A flow read down one rail, for a room too narrow for its drawing. Each node is a stop, drawn once. A stop
// the flow ends at, or one that leads straight to where the ways meet, sits beside the rail where it leaves it,
// so every such stop shows at once. One way on that runs longer is the rail itself. Two or more are a choice:
// the reader takes one at a time, and the rail under the choice is that way's. Where the ways meet again the
// rail carries on from the stop they share. An edge to a stop the rail draws somewhere else names that stop.

/** What leaves the rail at a stop without the rail following it. */
export type Aside = Readonly<{
  to: string
  /** The edges from the stop this leaves, by their place in the diagram's edges. */
  edges: ReadonlyArray<number>
  /** here: the stop is drawn beside the rail. ahead or back: the rail draws it further on, on another way or before, and this names it. */
  place: "here" | "ahead" | "back"
  /** The edges from a stop drawn here to the stop where the ways meet. */
  tail: ReadonlyArray<number>
}>

/** A stop on the rail, with what leaves the rail there. */
export interface Step {
  readonly node: string
  /** The edges that lead here from the stop above on the rail, none where the rail starts. */
  readonly into: ReadonlyArray<number>
  /** Whether the ways the stop above forks into meet again here. */
  readonly meets: boolean
  readonly asides: ReadonlyArray<Aside>
  /** The ways on a reader takes one at a time: none, or two or more. */
  readonly ways: ReadonlyArray<Way>
}

/** One way on from a fork: its stops, up to where the ways meet or the flow ends. */
export interface Way {
  readonly to: string
  /** The edges that start the way, none for a way that starts the flow. */
  readonly edges: ReadonlyArray<number>
  readonly steps: ReadonlyArray<Step>
  /** The edges from the way's last stop to the stop where the ways meet. */
  readonly tail: ReadonlyArray<number>
}

/** A flow as one rail of stops. Its own asides and ways are the flow's starts, where it has more than one. */
export type Rail = Readonly<{
  asides: ReadonlyArray<Aside>
  ways: ReadonlyArray<Way>
  steps: ReadonlyArray<Step>
}>

type Target = Readonly<{ to: string; edges: ReadonlyArray<number> }>

type Next = Target & Readonly<{ meets: boolean }>

/** What leaves a stop: what sits beside the rail there, the ways to choose from, the stops of the one way the rail follows to where the ways meet, and the stop after. */
type Forked = Pick<Step, "asides" | "ways"> & Readonly<{ steps: ReadonlyArray<Step>; next: Next | undefined }>

const targetsOf = (edges: ReadonlyArray<Readonly<{ to: string; index: number }>>): ReadonlyArray<Target> => {
  const targets = new Map<string, Array<number>>()
  for (const edge of edges) targets.set(edge.to, [...(targets.get(edge.to) ?? []), edge.index])
  return [...targets].map(([to, indexes]) => ({ to, edges: indexes }))
}

/** The diagram as a rail. An edge that closes a loop, in the order the diagram lists its edges, leads back. */
export const of = (diagram: Diagram): Rail => {
  const ids = diagram.nodes.map((node) => node.id)
  const known = new Set(ids)
  const leaving = new Map<string, Array<Readonly<{ to: string; index: number }>>>(ids.map((id) => [id, []]))
  diagram.edges.forEach((edge, index) => {
    if (known.has(edge.from) && known.has(edge.to)) leaving.get(edge.from)?.push({ to: edge.to, index })
  })
  const entered = new Set(diagram.edges.flatMap((edge) => (edge.from === edge.to ? [] : [edge.to])))
  const looping = new Set<number>()
  const walked = new Map<string, "open" | "done">()
  const walk = (id: string): void => {
    walked.set(id, "open")
    for (const edge of leaving.get(id) ?? []) {
      const state = walked.get(edge.to)
      if (state === "open") looping.add(edge.index)
      else if (state === undefined) walk(edge.to)
    }
    walked.set(id, "done")
  }
  for (const id of [...ids.filter((each) => !entered.has(each)), ...ids]) {
    if (!walked.has(id)) walk(id)
  }
  const ahead = new Map(ids.map((id) => [id, targetsOf((leaving.get(id) ?? []).filter((edge) => !looping.has(edge.index)))]))
  const behind = new Map(ids.map((id) => [id, targetsOf((leaving.get(id) ?? []).filter((edge) => looping.has(edge.index)))]))
  const onward = (id: string): ReadonlyArray<Target> => ahead.get(id) ?? []
  const led = new Set(ids.flatMap((id) => onward(id).map((target) => target.to)))
  const starts = ids.filter((id) => !led.has(id))
  const isEnd = (id: string): boolean => onward(id).length === 0 && (behind.get(id) ?? []).length === 0

  const reached = new Map<string, ReadonlySet<string>>()
  const reach = (id: string): ReadonlySet<string> => {
    const known = reached.get(id)
    if (known !== undefined) return known
    const found = new Set(onward(id).flatMap((target) => [target.to, ...reach(target.to)]))
    reached.set(id, found)
    return found
  }
  // Where ways meet: of the stops two or more of them reach, one the most of them do and, of those, the one
  // the most of the others lie after. A way that reaches no such stop runs to its own end.
  const meetingOf = (ways: ReadonlyArray<Target>, isOpen: (id: string) => boolean): string | undefined => {
    const reaches = ways.map((way) => reach(way.to))
    const met = new Map(ids.flatMap((id): ReadonlyArray<[string, number]> => {
      const count = isOpen(id) ? reaches.filter((reached) => reached.has(id)).length : 0
      return count > 1 ? [[id, count]] : []
    }))
    const after = (stop: string): number => [...reach(stop)].filter((each) => met.has(each)).length
    const isNearer = (stop: string, best: string): boolean => {
      const [most, least] = [met.get(stop) ?? 0, met.get(best) ?? 0]
      return most > least || (most === least && after(stop) > after(best))
    }
    return [...met.keys()].reduce<string | undefined>((best, stop) => (best === undefined || isNearer(stop, best) ? stop : best), undefined)
  }

  // The rail draws a stop once, where it first comes to it. Any other edge to the stop names it.
  const placed = new Set<string>()
  // The stops from `first` on. `stops` are where the ways around this run meet, the nearest last: the run ends
  // at the nearest, which the rail around it draws.
  const run = (first: Next | undefined, stops: ReadonlyArray<string>): Pick<Way, "steps" | "tail"> => {
    const stop = stops[stops.length - 1]
    const steps: Array<Step> = []
    for (let next = first; next !== undefined;) {
      if (next.to === stop) return { steps, tail: next.edges }
      placed.add(next.to)
      const fork = forked(onward(next.to), behind.get(next.to) ?? [], stops)
      steps.push({ node: next.to, into: next.edges, meets: next.meets, asides: fork.asides, ways: fork.ways }, ...fork.steps)
      next = fork.next
    }
    return { steps, tail: [] }
  }
  /**
   * What leaves a stop. With one way on the rail follows it. With more, a way to a stop the rail draws
   * somewhere else is named and not followed: one another way reaches, one drawn already, or one at or past
   * where the ways around this stop meet. A way that ends at its first stop is drawn beside the rail, and so is
   * a way that's one stop before the ways meet. What's left is followed where it's one way, and a choice where
   * it's more. The stop after is the one the ways meet at, though a way that never reaches it ends before it.
   */
  const forked = (targets: ReadonlyArray<Target>, back: ReadonlyArray<Target>, stops: ReadonlyArray<string>): Forked => {
    const stop = stops[stops.length - 1]
    const returns = back.map((target): Aside => ({ ...target, place: "back", tail: [] }))
    const isPast = (to: string): boolean => stops.some((each) => (each === to && each !== stop) || reach(each).has(to))
    const isElsewhere = (target: Target): boolean =>
      placed.has(target.to) || isPast(target.to) || targets.some((other) => other !== target && reach(other.to).has(target.to))
    const [only] = targets
    if (only !== undefined && targets.length === 1 && !isElsewhere(only)) {
      return { asides: returns, ways: [], steps: [], next: { ...only, meets: false } }
    }
    const rest = targets.filter((target) => !isElsewhere(target))
    const mains = rest.filter((target) => target.to !== stop && !isEnd(target.to))
    // The edge straight to where the ways around meet ends this run, unless another way runs on from here.
    const through = mains.length === 0 ? rest.find((target) => target.to === stop) : undefined
    const ends = rest.filter((target) => target.to !== stop && isEnd(target.to))
    for (const end of ends) placed.add(end.to)
    const asides = [
      ...returns,
      ...targets.flatMap((target): ReadonlyArray<Aside> =>
        target === through || mains.includes(target) ? [] : [{ ...target, place: ends.includes(target) ? "here" : "ahead", tail: [] }]
      )
    ]
    const [main] = mains
    if (main === undefined || mains.length === 1) {
      const next = main ?? through
      return { asides, ways: [], steps: [], next: next === undefined ? undefined : { ...next, meets: false } }
    }
    const meeting = meetingOf(mains, (id) => !placed.has(id) && !isPast(id))
    const around = meeting === undefined || meeting === stop ? stops : [...stops, meeting]
    const ways = mains.map((target): Way => ({ ...target, ...run({ ...target, meets: false }, around) }))
    const isShort = (way: Way): boolean =>
      meeting !== undefined && way.tail.length > 0 && way.steps.length === 1 &&
      way.steps.every((step) => step.asides.length === 0 && step.ways.length === 0)
    const short = ways.filter(isShort).map((way): Aside => ({ to: way.to, edges: way.edges, place: "here", tail: way.tail }))
    const long = ways.filter((way) => !isShort(way))
    const [followed] = long
    const isFollowed = followed !== undefined && long.length === 1
    return {
      asides: [...asides, ...short],
      ways: long.length > 1 ? long : [],
      steps: isFollowed ? followed.steps : [],
      next: meeting === undefined ? undefined : { to: meeting, edges: isFollowed ? followed.tail : [], meets: true }
    }
  }
  const start = forked(starts.map((to) => ({ to, edges: [] })), [], [])
  return { asides: start.asides, ways: start.ways, steps: [...start.steps, ...run(start.next, []).steps] }
}

/** The rail's stops in the order a reader takes them: a stop, what sits beside it, each way on, then the stop after. */
export const order = (rail: Rail): ReadonlyArray<string> => {
  const leaving = (at: Pick<Step, "asides" | "ways">): ReadonlyArray<string> => [
    ...at.asides.flatMap((aside) => (aside.place === "here" ? [aside.to] : [])),
    ...at.ways.flatMap((way) => along(way.steps))
  ]
  const along = (steps: ReadonlyArray<Step>): ReadonlyArray<string> => steps.flatMap((step) => [step.node, ...leaving(step)])
  return [...leaving(rail), ...along(rail.steps)]
}

/** Whether the way holds the stop: on its rail, beside it, or on a way that leaves it. */
export const holds = (way: Way, node: string): boolean =>
  way.steps.some((step) =>
    step.node === node || step.asides.some((aside) => aside.place === "here" && aside.to === node) || step.ways.some((inner) => holds(inner, node))
  )

/** Whether the stop the ways meet at comes right after what leaves this one, so a stop beside the rail there needn't name it. */
export const meetsNext = (at: Pick<Step, "ways">, next: Step | undefined): boolean => at.ways.length === 0 && next?.meets === true

/**
 * Whether the rail names a stop it draws somewhere else, which a drawing joins to it with a line: an edge to a
 * stop further on or back, or a stop beside the rail whose way on meets the others past the next stop.
 */
export const leaps = (rail: Rail): boolean => {
  const leaving = (at: Pick<Step, "asides" | "ways">, next: Step | undefined): boolean =>
    at.asides.some((aside) => aside.place !== "here" || (aside.tail.length > 0 && !meetsNext(at, next))) || at.ways.some((way) => along(way.steps))
  const along = (steps: ReadonlyArray<Step>): boolean => steps.some((step, position) => leaving(step, steps[position + 1]))
  return leaving(rail, rail.steps[0]) || along(rail.steps)
}
