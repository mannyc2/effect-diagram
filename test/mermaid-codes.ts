/**
 * Mermaid's character codes as Pele reads them, for the tests that hold a type's reader to Pele's parser. Before it
 * parses, Pele hides each code an author writes, `#quot;` or `#9829;`, behind characters of its own: `ﬂ°quot¶ß`,
 * or `ﬂ°°9829¶ß` for a number. Its parser gives each text back with the codes still hidden, and Pele reads a code
 * as its character where it draws the text, as `decodeEntities` reads it. `writtenCodes` and `written` write each
 * hidden code back as the author wrote it, as a reader leaves an id. `shown` is a label as a model holds it.
 *
 * `decodeEntities`, `writtenCodes` and the table of names are ported from Pele 1.13.0 (src/text/entities.ts),
 * Copyright (c) 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */

const NAMES =
  "amp:38,lt:60,gt:62,quot:34,apos:39,nbsp:160,shy:173,iexcl:161,cent:162,pound:163,curren:164,yen:165," +
  "sect:167,copy:169,laquo:171,not:172,reg:174,deg:176,plusmn:177,sup2:178,sup3:179,micro:181,para:182," +
  "middot:183,sup1:185,raquo:187,frac14:188,frac12:189,frac34:190,iquest:191,times:215,divide:247," +
  "ndash:8211,mdash:8212,lsquo:8216,rsquo:8217,sbquo:8218,ldquo:8220,rdquo:8221,bdquo:8222,dagger:8224," +
  "Dagger:8225,bull:8226,hellip:8230,permil:8240,prime:8242,Prime:8243,lsaquo:8249,rsaquo:8250,euro:8364," +
  "trade:8482,larr:8592,uarr:8593,rarr:8594,darr:8595,harr:8596,lArr:8656,uArr:8657,rArr:8658,dArr:8659," +
  "hArr:8660,forall:8704,part:8706,exist:8707,empty:8709,nabla:8711,isin:8712,notin:8713,ni:8715,prod:8719," +
  "sum:8721,minus:8722,radic:8730,infin:8734,and:8743,or:8744,cap:8745,cup:8746,int:8747,there4:8756," +
  "sim:8764,cong:8773,asymp:8776,ne:8800,equiv:8801,le:8804,ge:8805,sub:8834,sup:8835,sube:8838,supe:8839," +
  "oplus:8853,otimes:8855,perp:8869,sdot:8901,loz:9674,spades:9824,clubs:9827,hearts:9829,diams:9830," +
  "check:10003,cross:10007,AMP:38,LT:60,GT:62,QUOT:34,lsqb:91,rsqb:93,lcub:123,rcub:125,verbar:124," +
  "VerticalLine:124,midast:42,DiacriticalGrave:96,Hat:94,UnderBar:95,equals:61,colon:58,semi:59,num:35," +
  "percnt:37,lpar:40,rpar:41,lbrack:91,rbrack:93,lbrace:123,rbrace:125,vert:124,sol:47,bsol:92,quest:63," +
  "excl:33,ast:42,plus:43,comma:44,period:46,dollar:36,commat:64,grave:96,hat:94,lowbar:95,tilde:126," +
  "Alpha:913,Beta:914,Gamma:915,Delta:916,Epsilon:917,Zeta:918,Eta:919,Theta:920,Iota:921,Kappa:922," +
  "Lambda:923,Mu:924,Nu:925,Xi:926,Omicron:927,Pi:928,Rho:929,Sigma:931,Tau:932,Upsilon:933,Phi:934," +
  "Chi:935,Psi:936,Omega:937,alpha:945,beta:946,gamma:947,delta:948,epsilon:949,zeta:950,eta:951,theta:952," +
  "iota:953,kappa:954,lambda:955,mu:956,nu:957,xi:958,omicron:959,pi:960,rho:961,sigmaf:962,sigma:963," +
  "tau:964,upsilon:965,phi:966,chi:967,psi:968,omega:969"

const names: ReadonlyMap<string, string> = new Map(NAMES.split(",").map((pair) => {
  const at = pair.indexOf(":")
  return [pair.slice(0, at), String.fromCodePoint(Number(pair.slice(at + 1)))] as const
}))

/** The character a number stands for where it stands for one, a control character among them, as Pele reads a code. */
const character = (code: number, whole: string): string => (code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : whole)

const HTML = /&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|(\w+));/g
const OPEN = "ﬂ°"
const CLOSE = "¶ß"

/** Each hidden code as the HTML code Pele makes of it: what lies between `ﬂ°`, or `ﬂ°°` for a number, and the next `¶`, where `ß` follows it. */
const unhidden = (text: string): string => {
  let out = ""
  let last = 0
  for (let at = text.indexOf(OPEN); at !== -1;) {
    const end = text.indexOf("¶", at + 2)
    if (end === -1) break
    if (text[end + 1] === "ß") {
      const number = text[at + 2] === "°"
      out += text.slice(last, at) + (number ? "&#" : "&") + text.slice(at + (number ? 3 : 2), end) + ";"
      last = end + 2
    }
    at = text.indexOf(OPEN, end + 1)
  }
  return last === 0 ? text : out + text.slice(last)
}

/** A text of Pele's parser with each code, hidden or HTML's, read as its character, and left as written where it names none. */
export const decodeEntities = (text: string): string => {
  const open = text.includes(CLOSE) ? unhidden(text) : text
  return open.includes("&")
    ? open.replace(HTML, (whole: string, decimal?: string, hex?: string, name?: string) =>
      decimal !== undefined ? character(Number(decimal), whole) : hex !== undefined ? character(Number.parseInt(hex, 16), whole) : (names.get(name ?? "") ?? whole))
    : open
}

/** A text with each code still hidden in it written back as the author wrote it. */
export const writtenCodes = (text: string): string => (text.includes(CLOSE) ? text.replace(/ﬂ°°?(\w+)¶ß/g, "#$1;") : text)

const restored = (value: unknown): unknown =>
  typeof value === "string"
    ? writtenCodes(value)
    : Array.isArray(value)
    ? value.map(restored)
    : typeof value === "object" && value !== null
    ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, restored(item)]))
    : value

/** A value with every text it holds written back so: what a reader gives for the ids and names it reads no code in. */
export const written = <A>(value: A): A => restored(value) as A

/** Whether a drawing shows the character a number stands for: not a control character or half of a pair. */
const drawable = (code: number): boolean => code >= 0x20 && code <= 0x10ffff && !(code >= 0x7f && code <= 0x9f) && !(code >= 0xd800 && code <= 0xdfff)

const DRAWN = /#(\d+);|#([A-Za-z]\w*);|&#(\d+);|&#[xX]([0-9a-fA-F]+);|&(\w+);/g

/** A label as a drawing shows it: each code read, Mermaid's own and HTML's, where it names a character a drawing holds. */
const drawn = (text: string): string =>
  !text.includes(";") ? text : text.replace(DRAWN, (whole: string, own?: string, ownName?: string, decimal?: string, hex?: string, name?: string) => {
    const numbered = (code: number): string => (drawable(code) ? String.fromCodePoint(code) : whole)
    if (own !== undefined || decimal !== undefined) return numbered(Number(own ?? decimal))
    if (hex !== undefined) return numbered(Number.parseInt(hex, 16))
    return names.get(ownName ?? name ?? "") ?? whole
  })

const START = /[#&]#?\w+;/y

/** Characters with each `#` or `&` that would start a code written as a code, and an `&` just before one, so that a drawing shows them as they are. */
const kept = (text: string): string => {
  let out = ""
  let coded = false
  for (let index = text.length - 1; index >= 0; index--) {
    const char = text[index] ?? ""
    START.lastIndex = index
    coded = (char === "&" && coded) || ((char === "#" || char === "&") && START.test(text))
    out = (coded ? `#${char.charCodeAt(0)};` : char) + out
  }
  return out
}

/** A label of Pele's parser as a model holds it: the characters Pele draws, with any that a drawing would read as a code written as one. */
export const shown = (text: string): string => {
  const characters = decodeEntities(text)
  return drawn(characters) === characters ? characters : kept(characters)
}
