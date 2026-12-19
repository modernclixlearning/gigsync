/**
 * Syntax check for the ChordPro text of a song, for the editor.
 *
 * The parser never complains: a line it does not understand is shown as plain lyrics. That is the
 * right thing to do while playing, but while writing it hides the mistake (`A#7 D#7` in an intro
 * and the whole line turns white). This reads the same text and says where something will not be
 * understood, why, and — when there is an obvious correction — offers it as a quick fix.
 *
 * It mirrors what the parser accepts (`parseChordBars`, `parseChordPositions`…) and never has an
 * opinion about text the parser takes for lyrics on purpose.
 */

import {
  isNoChord,
  isValidChord,
  normalizeTypedChord,
  parseChordBars,
  parseSectionHeader,
} from './instrumental'
import { KNOWN_DIRECTIVES } from './parser'

export type LintSeverity = 'error' | 'warning' | 'info'

/** A text replacement (absolute offsets into the linted text) that fixes a diagnostic. */
export interface LintFix {
  label: string
  from: number
  to: number
  insert: string
}

export interface ChordProDiagnostic {
  /** Absolute offsets into the linted text. */
  from: number
  to: number
  severity: LintSeverity
  message: string
  fixes: LintFix[]
}

export interface LintOptions {
  /** Beats in a bar of the song (4 for 4/4) — used to split a bar between several chords. */
  beatsPerBar?: number
}

const LINE_BREAK = /\r\n|[\r\n\u2028\u2029\u0085]/g
const PICKUP = /^\^(\d+(?:\.\d+)?)$/
const STRICT_BEATS = /^\d+(?:\.\d+)?$/

/** Directives of standard ChordPro that name a part of the song, and the header that replaces them. */
const SECTION_DIRECTIVES: Record<string, string | null> = {
  start_of_verse: '[Verse]',
  sov: '[Verse]',
  start_of_chorus: '[Chorus]',
  soc: '[Chorus]',
  start_of_bridge: '[Bridge]',
  sob: '[Bridge]',
  start_of_tab: null,
  sot: null,
  end_of_verse: null,
  eov: null,
  end_of_chorus: null,
  eoc: null,
  end_of_bridge: null,
  eob: null,
  end_of_tab: null,
  eot: null,
}

/** One line being linted, with the invisible characters taken out and the way back to the real offsets. */
interface LineContext {
  clean: string
  /** `map[i]` is the offset (in the whole text) of the `i`-th character of `clean`; one extra for the end. */
  map: number[]
  out: ChordProDiagnostic[]
  beatsPerBar: number
}

const fix = (ctx: LineContext, label: string, from: number, to: number, insert: string): LintFix => ({
  label,
  from: ctx.map[from],
  to: ctx.map[to],
  insert,
})

function report(
  ctx: LineContext,
  from: number,
  to: number,
  severity: LintSeverity,
  message: string,
  fixes: LintFix[] = []
) {
  // An empty range cannot be underlined: widen it to the next character (or the one before, at the end).
  let start = from
  let end = to
  if (end <= start) {
    if (start < ctx.clean.length) end = start + 1
    else {
      end = start
      start = Math.max(0, start - 1)
    }
  }
  ctx.out.push({ from: ctx.map[start], to: ctx.map[end], severity, message, fixes })
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1))
      diagonal = above
    }
  }
  return row[b.length]
}

/** The known directive closest to a mistyped one (`titel` → `title`), if any is close enough. */
function nearestDirective(name: string): string | null {
  let best: string | null = null
  let bestDistance = 3
  for (const known of KNOWN_DIRECTIVES) {
    if (known.length < 3) continue
    const distance = editDistance(name, known)
    if (distance < bestDistance) {
      best = known
      bestDistance = distance
    }
  }
  return best
}

const isChordToken = (token: string) => isValidChord(token) || isNoChord(token)

/** Splits `total` beats between `count` chords as evenly as whole beats allow (4 between 3 → 2, 1, 1). */
function splitBeats(total: number, count: number): number[] | null {
  if (count < 1 || total < count) return null
  const base = Math.floor(total / count)
  const extra = total - base * count
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0))
}

// ---------------------------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------------------------

function lintDirective(ctx: LineContext, lead: number, trimmed: string) {
  const end = lead + trimmed.length
  if (!trimmed.endsWith('}')) {
    const hasBody = trimmed.length > 1
    report(
      ctx,
      lead,
      end,
      'error',
      'Falta cerrar la llave: las directivas se escriben {title: Nombre}.',
      hasBody ? [fix(ctx, 'Cerrar con }', end, end, '}')] : []
    )
    return
  }
  const match = trimmed.match(/^\{([^:}]+)(?::\s*(.*))?\}$/)
  if (!match) return
  const name = match[1].trim().toLowerCase()

  if (name in SECTION_DIRECTIVES) {
    const header = SECTION_DIRECTIVES[name]
    report(
      ctx,
      lead,
      end,
      'warning',
      `GigSync no usa {${name}}: las partes de la canción se marcan con un encabezado entre corchetes, como [Verse] o [Estribillo].`,
      header ? [fix(ctx, `Usar ${header}`, lead, end, header)] : [fix(ctx, 'Quitar la línea', lead, end, '')]
    )
    return
  }

  if (!KNOWN_DIRECTIVES.includes(name)) {
    const near = nearestDirective(name)
    report(
      ctx,
      lead,
      end,
      'warning',
      near ? `No conozco la directiva «${name}». ¿Quisiste decir «${near}»?` : `No conozco la directiva «${name}»: se muestra como texto.`,
      near
        ? [fix(ctx, `Cambiar por {${near}${match[2] !== undefined ? `: ${match[2]}` : ''}}`, lead, end, `{${near}${match[2] !== undefined ? `: ${match[2]}` : ''}}`)]
        : []
    )
    return
  }

  if (/^\{[^:}]+:\s*\}$/.test(trimmed) && !/\{[^:}]+:\s+\}/.test(trimmed)) {
    report(ctx, lead, end, 'warning', `Falta el valor de {${name}}: se muestra como texto.`)
  }
}

function lintSectionHeader(ctx: LineContext, lead: number, trimmed: string, name: string) {
  if (!name.includes('|')) return
  const end = lead + trimmed.length
  const match = name.match(/^(.*?)\s*\|\s*(\d+)\s*\S*$/)
  report(
    ctx,
    lead,
    end,
    'warning',
    'Un encabezado con compases se escribe «[Intro | 4 bars]»; así se toma como una parte llamada «' + name + '».',
    match ? [fix(ctx, `Usar [${match[1]} | ${match[2]} bars]`, lead, end, `[${match[1]} | ${match[2]} bars]`)] : []
  )
}

/** A cell of a line of bars that the parser does not understand: say which part, and why. */
function lintBarCell(ctx: LineContext, cellFrom: number, cellText: string) {
  const startCount = ctx.out.length
  let body = cellText

  // `(label)` at the end; an unclosed one swallows the rest of the cell.
  const open = body.indexOf('(')
  if (open !== -1) {
    if (!/\([^)]*\)\s*$/.test(body)) {
      report(ctx, cellFrom + open, cellFrom + cellText.length, 'error', 'Falta cerrar el paréntesis de la etiqueta.', [
        fix(ctx, 'Cerrar con )', cellFrom + cellText.length, cellFrom + cellText.length, ')'),
      ])
    }
    body = body.slice(0, open)
  }

  const tokens = [...body.matchAll(/\S+/g)].map((m) => ({ text: m[0], from: cellFrom + m.index!, to: cellFrom + m.index! + m[0].length }))

  // `^2.5`: the first chord comes in part-way through the bar.
  if (tokens[0]?.text.startsWith('^')) {
    const first = tokens.shift()!
    const match = first.text.match(PICKUP)
    if (!match || !(parseFloat(match[1]) > 0)) {
      report(ctx, first.from, first.to, 'error', `«${first.text}» no se entiende: para entrar a mitad de compás se escribe ^2.5 antes del acorde (^2.5 E7).`)
    }
  }

  const items: { chord: (typeof tokens)[number]; beats?: number }[] = []
  for (const token of tokens) {
    if (isChordToken(token.text)) {
      items.push({ chord: token })
      continue
    }
    const previous = items[items.length - 1]
    const asNumber = Number(token.text.replace(',', '.'))
    const looksNumeric = /^[\d.,]+$/.test(token.text) && Number.isFinite(asNumber)

    if (looksNumeric) {
      if (!previous) {
        report(ctx, token.from, token.to, 'error', `«${token.text}» sobra: los tiempos van después de un acorde (F 3).`)
      } else if (previous.beats !== undefined) {
        report(ctx, token.from, token.to, 'error', `«${token.text}» sobra: «${previous.chord.text}» ya dice cuántos tiempos dura.`, [
          fix(ctx, 'Quitar', token.from, token.to, ''),
        ])
      } else if (!(asNumber > 0)) {
        report(ctx, token.from, token.to, 'error', 'Los tiempos tienen que ser un número mayor que 0.')
      } else if (!STRICT_BEATS.test(token.text) || String(asNumber) !== token.text) {
        report(ctx, token.from, token.to, 'warning', `«${token.text}» no es un número de tiempos válido: se escribe ${asNumber} (con punto, sin ceros de más).`, [
          fix(ctx, `Escribir ${asNumber}`, token.from, token.to, String(asNumber)),
        ])
        previous.beats = asNumber
      } else {
        previous.beats = asNumber
      }
      continue
    }

    const typed = normalizeTypedChord(token.text)
    if (typed) {
      report(ctx, token.from, token.to, 'warning', `«${token.text}» no es un acorde: los acordes llevan la nota en mayúscula. ¿Quisiste decir «${typed}»?`, [
        fix(ctx, `Cambiar por ${typed}`, token.from, token.to, typed),
      ])
      items.push({ chord: token })
      continue
    }

    report(
      ctx,
      token.from,
      token.to,
      'error',
      previous
        ? `«${token.text}» no se entiende: después de «${previous.chord.text}» va un número de tiempos (por ejemplo ${previous.chord.text} 2) u otro acorde.`
        : `«${token.text}» no es un acorde que GigSync reconozca.`
    )
  }

  // Everything was readable and the cell still fails: several chords and some without beats.
  if (ctx.out.length === startCount && items.length > 1 && items.some((item) => item.beats === undefined)) {
    const span = { from: items[0].chord.from, to: tokens[tokens.length - 1].to }
    const given = items.reduce((sum, item) => sum + (item.beats ?? 0), 0)
    const missing = items.filter((item) => item.beats === undefined).length
    const shares = splitBeats(ctx.beatsPerBar - given, missing)
    let share = 0
    const rebuilt = items
      .map((item) => `${item.chord.text} ${item.beats ?? shares?.[share++]}`)
      .join(' ')
    const names = items.map((item) => item.chord.text).join(' ')
    report(
      ctx,
      span.from,
      span.to,
      'error',
      `«${names}»: con varios acordes en un mismo compás hay que decir cuántos tiempos dura cada uno. Si no, la línea entera se toma como letra.`,
      shares ? [fix(ctx, `Escribir ${rebuilt}`, span.from, span.to, rebuilt)] : []
    )
  }
}

function lintBarsLine(ctx: LineContext, lead: number, trimmed: string) {
  if (parseChordBars(trimmed)) return

  // Cells between the bar lines, without a repeat marker at the end (`x4`).
  const repeat = trimmed.match(/\s*x\d+\s*$/i)
  const limit = repeat ? repeat.index! : trimmed.length
  const cells = [...trimmed.slice(0, limit).matchAll(/[^|]+/g)]
    .map((m) => {
      const text = m[0].trim()
      return { text, from: lead + m.index! + (m[0].length - m[0].trimStart().length) }
    })
    .filter((cell) => cell.text)
  if (cells.length === 0) return

  // Only a line that is trying to be bars gets remarks: a lyric with a pipe in it stays a lyric.
  const firstToken = (cell: { text: string }) => cell.text.replace(/^\^\S+\s*/, '').split(/\s+/)[0] ?? ''
  const chordish = (token: string) => isChordToken(token) || normalizeTypedChord(token) !== null
  const intended = cells.some((cell) => parseChordBars(cell.text)) || cells.every((cell) => chordish(firstToken(cell)))
  if (!intended) return

  for (const cell of cells) {
    if (!parseChordBars(cell.text)) lintBarCell(ctx, cell.from, cell.text)
  }
}

/** `Am G C F` with nothing between: read as lyrics. Offer the bars. */
function lintBarelessChords(ctx: LineContext, lead: number, trimmed: string) {
  const tokens = trimmed.split(/\s+/)
  if (tokens.length < 2 || !tokens.every(isChordToken)) return
  if (parseChordBars(trimmed)) return
  const barred = `${tokens.join(' | ')} |`
  report(
    ctx,
    lead,
    lead + trimmed.length,
    'info',
    'Varios acordes juntos se toman como letra. Separá los compases con | (o poné los tiempos de cada acorde).',
    [fix(ctx, `Escribir ${barred}`, lead, lead + trimmed.length, barred)]
  )
}

const looksLikeChord = (name: string) => /^[A-Ga-g][#b]?[\w#+°ø/()-]{0,7}$/.test(name)

function lintLyricLine(ctx: LineContext) {
  const { clean } = ctx
  const groups = /\[([^\]]+)\]/g
  let match: RegExpExecArray | null
  let chordsSeen = 0
  let pickupSeen = false
  let previous: { beats?: number } | null = null
  const rest = clean.split('')

  while ((match = groups.exec(clean)) !== null) {
    const start = match.index
    const end = start + match[0].length
    for (let i = start; i < end; i++) rest[i] = ' '
    const content = match[1]
    const contentFrom = start + 1
    const before = clean.slice(0, start).trim()

    const pickup = content.match(PICKUP)
    if (pickup) {
      const value = parseFloat(pickup[1])
      if (chordsSeen === 0 && !pickupSeen && !before) {
        if (value > 0) pickupSeen = true
      } else if (chordsSeen === 0 && pickupSeen) {
        // Another mark before the first chord: the levare is split between words.
      } else if (chordsSeen > 0) {
        if (value > 0) {
          if (previous?.beats !== undefined && previous.beats > value + 1e-9) {
            previous.beats = Math.round((previous.beats - value) * 1000) / 1000
            previous = { beats: value }
          } else {
            report(
              ctx,
              start,
              end,
              'warning',
              `Un [^${pickup[1]}] después de un acorde adelanta las palabras ese tiempo: el acorde de antes tiene que decir sus tiempos y durar más (por ejemplo [Am:4]).`
            )
          }
        }
      } else {
        report(
          ctx,
          start,
          end,
          'warning',
          'El levare [^N] va al principio de la línea, antes de la letra y de cualquier acorde. Acá se muestra como texto.',
          [fix(ctx, 'Mover al principio', start, end, '')]
        )
      }
      continue
    }

    const colon = content.indexOf(':')
    const name = colon === -1 ? content : content.slice(0, colon)
    const suffix = colon === -1 ? undefined : content.slice(colon + 1)

    // Tie: `[:2]`.
    if (name.trim() === '' && suffix !== undefined) {
      const value = parseFloat(suffix)
      if (!isNaN(value) && value > 0) {
        chordsSeen++
        previous = { beats: value }
      } else {
        report(ctx, start, end, 'warning', 'Los tiempos de la ligadura tienen que ser un número mayor que 0 (por ejemplo [:2]).')
      }
      continue
    }

    if (isChordToken(name)) {
      chordsSeen++
      let beats: number | undefined
      if (suffix !== undefined) {
        const text = suffix.trim()
        const suffixFrom = contentFrom + colon + 1
        const suffixTo = contentFrom + content.length
        if (/^\d+,\d+$/.test(text)) {
          const dotted = text.replace(',', '.')
          report(ctx, suffixFrom, suffixTo, 'warning', `Los decimales de los tiempos van con punto, no con coma: ${dotted}.`, [
            fix(ctx, `Escribir ${dotted}`, suffixFrom, suffixTo, dotted),
          ])
          beats = parseFloat(dotted)
        } else if (STRICT_BEATS.test(text) && parseFloat(text) > 0) {
          beats = parseFloat(text)
        } else {
          report(ctx, suffixFrom, suffixTo, 'warning', 'Los tiempos tienen que ser un número mayor que 0 (por ejemplo [Am:2]); sin eso el acorde dura lo que dure la palabra.', [
            fix(ctx, 'Quitar los tiempos', contentFrom + colon, suffixTo, ''),
          ])
        }
      }
      previous = { beats }
      continue
    }

    // Not a chord: the parser leaves it in the text as it is.
    const typed = normalizeTypedChord(name)
    if (typed) {
      report(ctx, contentFrom, contentFrom + name.length, 'warning', `«${name}» no es un acorde: la nota va en mayúscula. ¿Quisiste decir «${typed}»?`, [
        fix(ctx, `Cambiar por ${typed}`, contentFrom, contentFrom + name.length, typed),
      ])
    } else if (looksLikeChord(name)) {
      report(ctx, start, end, 'info', `«${name}» no es un acorde que GigSync reconozca: se muestra como texto.`)
    }
  }

  // A bracket that never closes.
  const rested = rest.join('')
  for (let at = rested.indexOf('['); at !== -1; at = rested.indexOf('[', at + 1)) {
    const run = rested.slice(at + 1).match(/^[^\s[\]]*/)![0]
    const closeAt = at + 1 + run.length
    report(
      ctx,
      at,
      closeAt,
      'error',
      'Falta cerrar el corchete: los acordes se escriben [Am].',
      run ? [fix(ctx, 'Cerrar con ]', closeAt, closeAt, ']')] : []
    )
  }
}

// ---------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------

/** Remarks on the lines of `text` that will not be read the way they were written. */
export function lintChordPro(text: string, options: LintOptions = {}): ChordProDiagnostic[] {
  const beatsPerBar = options.beatsPerBar && options.beatsPerBar > 0 ? options.beatsPerBar : 4
  const out: ChordProDiagnostic[] = []

  const lines: { text: string; start: number }[] = []
  let last = 0
  for (const match of text.matchAll(LINE_BREAK)) {
    lines.push({ text: text.slice(last, match.index), start: last })
    last = match.index! + match[0].length
  }
  lines.push({ text: text.slice(last), start: last })

  for (const line of lines) {
    // Invisible characters (zero-width space…) are not part of the text: lint without them,
    // keeping the way back to where they were.
    let clean = ''
    const map: number[] = []
    let index = 0
    for (const char of line.text) {
      if (!/\p{Cf}/u.test(char)) {
        for (let unit = 0; unit < char.length; unit++) map.push(line.start + index + unit)
        clean += char
      }
      index += char.length
    }
    map.push(line.start + line.text.length)

    const trimmed = clean.trim()
    if (!trimmed) continue
    const ctx: LineContext = { clean, map, out, beatsPerBar }
    const lead = clean.length - clean.trimStart().length

    if (trimmed.startsWith('{')) {
      lintDirective(ctx, lead, trimmed)
      continue
    }

    const header = parseSectionHeader(trimmed)
    if (header) {
      lintSectionHeader(ctx, lead, trimmed, header.name)
      continue
    }

    if (trimmed.includes('|') && !trimmed.includes('[')) {
      lintBarsLine(ctx, lead, trimmed)
      continue
    }

    if (!trimmed.includes('[') && !trimmed.includes('|')) {
      lintBarelessChords(ctx, lead, trimmed)
      continue
    }

    lintLyricLine(ctx)
  }

  return out
}
