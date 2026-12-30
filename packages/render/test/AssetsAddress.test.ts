/**
 * Which addresses are the public internet's, by the ends of each range that is not (IANA's special-purpose registries),
 * and which texts are an address at all. Each is written out by hand.
 */
import * as Assets from "@effect-diagram/render/Assets"
import { describe, expect, it } from "@effect/vitest"
import * as Option from "effect/Option"

describe("Assets.isPublicAddress, by range", () => {
  /**
   * A range: its name, the address before it, its first, its last and the one after; none where that is another's, or
   * is in none IANA has given out (all of IPv6 but `2000::/3`), of which nothing is said here.
   */
  type Range = readonly [string, string | undefined, string, string, string | undefined]
  const ranges: ReadonlyArray<Range> = [
    ["this network", undefined, "0.0.0.0", "0.255.255.255", "1.0.0.0"],
    ["private, 10", "9.255.255.255", "10.0.0.0", "10.255.255.255", "11.0.0.0"],
    ["shared", "100.63.255.255", "100.64.0.0", "100.127.255.255", "100.128.0.0"],
    ["loopback", "126.255.255.255", "127.0.0.0", "127.255.255.255", "128.0.0.0"],
    ["link-local", "169.253.255.255", "169.254.0.0", "169.254.255.255", "169.255.0.0"],
    ["private, 172.16", "172.15.255.255", "172.16.0.0", "172.31.255.255", "172.32.0.0"],
    ["protocol assignments", "191.255.255.255", "192.0.0.0", "192.0.0.255", "192.0.1.0"],
    ["documentation, 192.0.2", "192.0.1.255", "192.0.2.0", "192.0.2.255", "192.0.3.0"],
    ["private, 192.168", "192.167.255.255", "192.168.0.0", "192.168.255.255", "192.169.0.0"],
    ["benchmarks", "198.17.255.255", "198.18.0.0", "198.19.255.255", "198.20.0.0"],
    ["documentation, 198.51.100", "198.51.99.255", "198.51.100.0", "198.51.100.255", "198.51.101.0"],
    ["documentation, 203.0.113", "203.0.112.255", "203.0.113.0", "203.0.113.255", "203.0.114.0"],
    ["multicast", "223.255.255.255", "224.0.0.0", "239.255.255.255", undefined],
    ["reserved", undefined, "240.0.0.0", "255.255.255.255", undefined],
    ["no address, and this machine", undefined, "::", "::1", undefined],
    [
      "NAT64 of one's own",
      "64:ff9b:0:ffff:ffff:ffff:ffff:ffff",
      "64:ff9b:1::",
      "64:ff9b:1:ffff:ffff:ffff:ffff:ffff",
      "64:ff9b:2::"
    ],
    ["discard", undefined, "100::", "100::ffff:ffff:ffff:ffff", undefined],
    ["the dummy prefix", undefined, "100:0:0:1::", "100:0:0:1:ffff:ffff:ffff:ffff", undefined],
    ["Teredo", undefined, "2001::", "2001:0:ffff:ffff:ffff:ffff:ffff:ffff", "2001:1::"],
    ["benchmarks, IPv6", "2001:1:ffff::", "2001:2::", "2001:2:0:ffff:ffff:ffff:ffff:ffff", "2001:2:1::"],
    ["ORCHID", "2001:f:ffff:ffff:ffff:ffff:ffff:ffff", "2001:10::", "2001:1f:ffff:ffff:ffff:ffff:ffff:ffff", undefined],
    ["ORCHIDv2", undefined, "2001:20::", "2001:2f:ffff:ffff:ffff:ffff:ffff:ffff", "2001:30::"],
    [
      "documentation, IPv6",
      "2001:db7:ffff:ffff:ffff:ffff:ffff:ffff",
      "2001:db8::",
      "2001:db8:ffff:ffff:ffff:ffff:ffff:ffff",
      "2001:db9::"
    ],
    [
      "documentation, 3fff",
      "3ffe:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
      "3fff::",
      "3fff:fff:ffff:ffff:ffff:ffff:ffff:ffff",
      "3fff:1000::"
    ],
    ["segment routing", undefined, "5f00::", "5f00:ffff:ffff:ffff:ffff:ffff:ffff:ffff", undefined],
    ["unique-local", undefined, "fc00::", "fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff", undefined],
    ["reserved, IPv6", undefined, "fe00::", "fe7f:ffff:ffff:ffff:ffff:ffff:ffff:ffff", undefined],
    ["link-local, IPv6", undefined, "fe80::", "febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff", undefined],
    ["site-local", undefined, "fec0::", "feff:ffff:ffff:ffff:ffff:ffff:ffff:ffff", undefined],
    ["multicast, IPv6", undefined, "ff00::", "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff", undefined]
  ]
  for (const [what, before, first, last, after] of ranges) {
    it(`refuses ${what}, from ${first} to ${last}, and no more`, () => {
      const wanted = [[before, true], [first, false], [last, false], [after, true]] as const
      for (const [address, open] of wanted) {
        if (address !== undefined) {
          expect([address, Assets.isPublicAddress(address)]).toEqual([address, Option.some(open)])
        }
      }
    })
  }
})

describe("Assets.isPublicAddress, for IPv4 carried in IPv6", () => {
  // 93.184.216.34 is 5db8:d822 in hex; 10.0.0.1 is a00:1.
  const ways: ReadonlyArray<readonly [string, string, string]> = [
    ["mapped", "::ffff:93.184.216.34", "::ffff:10.0.0.1"],
    ["mapped, in hex", "::FFFF:5DB8:D822", "::ffff:a00:1"],
    ["translated", "::ffff:0:93.184.216.34", "::ffff:0:10.0.0.1"],
    ["compatible", "::93.184.216.34", "::10.0.0.1"],
    ["by NAT64", "64:ff9b::93.184.216.34", "64:ff9b::a00:1"],
    ["by 6to4", "2002:5db8:d822::1", "2002:a00:1:5db8:d822::"]
  ]
  for (const [what, open, closed] of ways) {
    it(`goes by the address carried: ${what}`, () => {
      expect([Assets.isPublicAddress(open), Assets.isPublicAddress(closed)]).toEqual([
        Option.some(true),
        Option.some(false)
      ])
    })
  }

  // The same 10.0.0.1 at the end of an address whose start is none of these: it is the address's own last groups.
  for (const address of ["1::ffff:a00:1", "2600:0:0:0:0:ffff:a00:1", "65:ff9b::a00:1", "2003:a00:1::"]) {
    it(`reads no IPv4 address in ${address}`, () => {
      expect(Assets.isPublicAddress(address)).toEqual(Option.some(true))
    })
  }
})

describe("Assets.isPublicAddress, for an address written another way", () => {
  // 8.8.8.8 as fewer parts, the last filling what is left: 8 · 65536 + 8 · 256 + 8 = 526344, and 2056 of 16 bits.
  const same: ReadonlyArray<readonly [string, string, boolean]> = [
    ["8.526344", "8.8.8.8", true],
    ["8.8.2056", "8.8.8.8", true],
    ["010.8.8.8", "8.8.8.8, its first part in octal", true],
    ["0X8.0x8.8.8", "8.8.8.8, partly in hex", true],
    ["172.1048577", "172.16.0.1", false],
    ["192.168.257", "192.168.1.1", false],
    ["0x", "0.0.0.0", false],
    ["10.0.0.1.", "10.0.0.1, with a name's dot at its end", false],
    ["8.8.8.8.", "8.8.8.8, with a name's dot at its end", true],
    ["1.2.65535", "1.2.255.255", true],
    ["4294967295", "255.255.255.255", false],
    ["[::1]", "::1, in a URL's brackets", false],
    ["fe80::1%eth0", "fe80::1, with its link", false],
    ["[2600::1%25en0]", "2600::1, with both", true],
    ["1:2:3:4:5:6:7::", "1:2:3:4:5:6:7:0", true],
    ["fd12:3456:789a:1:2:3:4:5", "all eight groups of it", false]
  ]
  for (const [address, what, open] of same) {
    it(`reads ${address} as ${what}`, () => {
      expect(Assets.isPublicAddress(address)).toEqual(Option.some(open))
    })
  }

  const none: ReadonlyArray<string> = [
    "",
    "example.test",
    "a",
    "1.2.3.4.5",
    "256.1.1.1",
    "1.2.3.256",
    "1.2.65536",
    "4294967296",
    "08.0.0.1",
    "0xg.0.0.1",
    "1..2.3",
    "1.2.3.4..",
    "-1.2.3.4",
    "1.2.3.4a",
    ":",
    "1:2:3:4:5:6:7",
    "1:2:3:4:5:6:7:8:9",
    "1::2::3",
    "1:2:3:4::5:6:7:8",
    "12345::",
    "g::",
    "::1.2.3",
    "::256.1.1.1",
    "::01.2.3.4",
    "1.2.3.4::"
  ]
  for (const address of none) {
    it(`reads no address in ${JSON.stringify(address)}`, () => {
      expect(Assets.isPublicAddress(address)).toEqual(Option.none())
    })
  }
})
