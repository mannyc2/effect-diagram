import * as Geometry from "../model/Geometry.ts"
import type { Box } from "../model/Geometry.ts"

export type Size = Readonly<{ width: number; height: number }>

export type Input = Readonly<{
  track: "right" | "down" | "circle"
  sizes: ReadonlyArray<Size>
  order: ReadonlyArray<number>
  hub: number | undefined
  start: number
  gap: number
  spoke: number
}>

const STEP = 4

const LIMIT = 4000

const grown = (box: Box, by: number): Box => ({ x: box.x - by, y: box.y - by, width: box.width + by * 2, height: box.height + by * 2 })

const NONE: Size = { width: 0, height: 0 }

const line = (input: Input, isRow: boolean): ReadonlyArray<Box> => {
  const { sizes, gap } = input
  const cross = Math.max(0, ...sizes.map((size) => (isRow ? size.height : size.width)))
  const starts = new Map<number, number>()
  input.order.reduce((at, index) => {
    const size = sizes[index] ?? NONE
    starts.set(index, at)
    return at + (isRow ? size.width : size.height) + gap
  }, 0)
  return sizes.map((size, index) => {
    const at = starts.get(index) ?? 0
    return isRow
      ? { x: at, y: (cross - size.height) / 2, width: size.width, height: size.height }
      : { x: (cross - size.width) / 2, y: at, width: size.width, height: size.height }
  })
}

const ring = (input: Input): ReadonlyArray<Box> => {
  const stations = input.order.filter((index) => index !== input.hub)
  const count = Math.max(1, stations.length)
  const at = (radius: number): ReadonlyArray<Box> =>
    input.sizes.map((size, index) => {
      if (index === input.hub) return { x: -size.width / 2, y: -size.height / 2, width: size.width, height: size.height }
      const angle = ((input.start + (stations.indexOf(index) * 360) / count) * Math.PI) / 180
      const middle = { x: radius * Math.sin(angle), y: -radius * Math.cos(angle) }
      return { x: middle.x - size.width / 2, y: middle.y - size.height / 2, width: size.width, height: size.height }
    })
  const isClear = (boxes: ReadonlyArray<Box>): boolean =>
    boxes.every((a, i) =>
      boxes.every((b, j) => {
        if (j <= i) return true
        const room = i === input.hub || j === input.hub ? input.spoke : input.gap
        return !Geometry.overlaps(grown(a, room / 2), grown(b, room / 2))
      })
    )
  let radius = 0
  while (!isClear(at(radius)) && radius < LIMIT) radius += STEP
  return at(radius)
}

export const place = (input: Input): ReadonlyArray<Box> =>
  input.track === "circle" ? ring(input) : line(input, input.track === "right")
