/**
 * The character codes Mermaid text puts in a label, where the character itself would end the label or start a
 * comment: `#35;` and `#quot;` in Mermaid's own form, and `&#35;`, `&#x23;` and `&quot;` as HTML writes them.
 * A reader keeps a label as written, and `Label` reads its codes where the label becomes words to draw or say.
 *
 * The table of names is Pele 1.13.0's (src/text/entities.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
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
  return [pair.slice(0, at), String.fromCodePoint(Number(pair.slice(at + 1)))]
}))

/** The character a name stands for, as HTML spells the name: `quot`, `hearts`, `Alpha`. */
export const named = (name: string): string | undefined => names.get(name)

/** Whether a number stands for a character a drawing can hold: not a control character or half of a pair. */
const drawable = (code: number): boolean => code >= 0x20 && code <= 0x10ffff && !(code >= 0x7f && code <= 0x9f) && !(code >= 0xd800 && code <= 0xdfff)

const CODE = /#(\d+);|#([A-Za-z]\w*);|&#(\d+);|&#[xX]([0-9a-fA-F]+);|&(\w+);/g

const START = /[#&]#?\w+;/y

/**
 * The text with each character a place in Mermaid text can't hold written as its code: `#quot;` for a quote
 * between quotes, `#59;` for a semicolon that would end a statement. A `#` or an `&` that would read as the
 * start of a code is written as one too, and so is an `&` just before a character that becomes a code, since
 * `&#59;` is a code itself. Everything else stays as it is, so a file changes no more than it must. For a
 * writer whose reader reads codes into the model, so that the reader gives the same text back.
 */
export const encode = (text: string, unsafe: string): string => {
  let out = ""
  // From the end, so that each `&` knows whether the character after it became a code.
  let coded = false
  for (let index = text.length - 1; index >= 0; index--) {
    const char = text[index] ?? ""
    START.lastIndex = index
    coded = unsafe.includes(char) || (char === "&" && coded) || ((char === "#" || char === "&") && START.test(text))
    out = (!coded ? char : char === "\"" ? "#quot;" : `#${char.charCodeAt(0)};`) + out
  }
  return out
}

/**
 * A label spelled for a place that can't hold the `unsafe` characters. A label's codes stand for characters,
 * so they are read first, and `encode` writes a code wherever the place then needs one.
 */
export const fit = (label: string, unsafe: string): string => encode(decode(label), unsafe)

/**
 * Codes read as characters by a rule for numbers: each code a text holds written as its character, and left as it
 * is where it names nothing or a number names one `holds` refuses.
 */
export const decodeWith = (holds: (code: number) => boolean) => {
  const numbered = (code: number, whole: string): string => (holds(code) ? String.fromCodePoint(code) : whole)
  return (text: string): string =>
    !text.includes(";")
      ? text
      : text.replace(CODE, (whole: string, own?: string, ownName?: string, decimal?: string, hex?: string, name?: string) => {
        if (own !== undefined || decimal !== undefined) return numbered(Number(own ?? decimal), whole)
        if (hex !== undefined) return numbered(Number.parseInt(hex, 16), whole)
        return named(ownName ?? name ?? "") ?? whole
      })
}

/** The label with each code it holds written as the character, and left as it is where the code names nothing or a character a drawing can't hold. */
export const decode = decodeWith(drawable)
