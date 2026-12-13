// Ogólny parser arkusza grafiku (HTML z Excela / strona z tabelą / CSV / TSV).
// Szuka wiersza nagłówkowego z numerami dni miesiąca, a pod nim wierszy
// pracowników, których komórki w kolumnach dni zawierają zmiany
// (np. "8-16", "8:00-16:00", "8.00–16.30") albo kody (np. "W", "U").

export type GrafikShift = {
  day: number
  month?: number // 0-11, gdy arkusz zawiera daty z sąsiednich miesięcy
  raw: string
  start?: string
  end?: string
  planHours?: string
  doneHours?: string
}

export type GrafikEmployee = {
  name: string
  shifts: GrafikShift[]
}

export type GrafikParseResult = {
  employees: GrafikEmployee[]
  month?: number // 0-11
  year?: number
  dayColumns: number
  debug?: string
}

const MONTH_NAMES: Record<string, number> = {
  styczen: 0, stycznia: 0, luty: 1, lutego: 1, marzec: 2, marca: 2,
  kwiecien: 3, kwietnia: 3, maj: 4, maja: 4, czerwiec: 5, czerwca: 5,
  lipiec: 6, lipca: 6, sierpien: 7, sierpnia: 7, wrzesien: 8, wrzesnia: 8,
  pazdziernik: 9, pazdziernika: 9, listopad: 10, listopada: 10,
  grudzien: 11, grudnia: 11,
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/\s+/g, ' ')
    .trim()
}

function detectMonthYear(text: string): { month?: number; year?: number } {
  const flat = normalize(text)
  let month: number | undefined
  for (const [name, idx] of Object.entries(MONTH_NAMES)) {
    if (new RegExp(`\\b${name}\\b`).test(flat)) { month = idx; break }
  }
  const yearMatch = flat.match(/\b(20\d{2})\b/)
  return { month, year: yearMatch ? Number(yearMatch[1]) : undefined }
}

function parseShiftCell(raw: string): { start?: string; end?: string } {
  const m = raw.match(
    /(\d{1,2})(?:[:.](\d{2}))?\s*[-–—]\s*(\d{1,2})(?:[:.](\d{2}))?/,
  )
  if (!m) return {}
  const fmt = (h: string, min?: string) =>
    `${String(Number(h)).padStart(2, '0')}:${min ?? '00'}`
  const start = fmt(m[1], m[2])
  const end = fmt(m[3], m[4])
  if (Number(m[1]) > 23 || Number(m[3]) > 24) return {}
  return { start, end }
}

function rowsFromHtml(content: string): string[][] {
  const doc = new DOMParser().parseFromString(content, 'text/html')
  const rows: string[][] = []
  doc.querySelectorAll('table').forEach((table) => {
    table.querySelectorAll('tr').forEach((tr) => {
      const cells: string[] = []
      tr.querySelectorAll('th, td').forEach((cell) => {
        const span = Math.max(1, Number(cell.getAttribute('colspan')) || 1)
        const text = (cell.textContent || '').replace(/\s+/g, ' ').trim()
        cells.push(text)
        for (let i = 1; i < span; i++) cells.push('')
      })
      if (cells.some((c) => c)) rows.push(cells)
    })
  })
  return rows
}

function rowsFromDelimited(content: string): string[][] {
  const lines = content.split(/\r?\n/).filter((l) => l.trim())
  if (!lines.length) return []
  const delimiter = ['\t', ';', ','].sort(
    (a, b) => lines[0].split(b).length - lines[0].split(a).length,
  )[0]
  return lines.map((l) => l.split(delimiter).map((c) => c.replace(/^"|"$/g, '').trim()))
}

const HEADER_WORDS = [
  'pracownik', 'imie', 'nazwisko', 'nazwa', 'dzien', 'data', 'razem',
  'suma', 'godziny', 'uwagi', 'lp', 'nr', 'stanowisko', 'zespol',
]

export function parseGrafik(content: string, fileName = ''): GrafikParseResult {
  const { month, year } = detectMonthYear(`${fileName} ${content.slice(0, 4000)}`)
  const rows = /<table[\s>]/i.test(content)
    ? rowsFromHtml(content)
    : rowsFromDelimited(content)

  const gallup = parseGallupLayout(rows, month, year)
  if (gallup) return gallup

  // Wiersz nagłówkowy: najwięcej komórek będących numerem dnia (1-31),
  // najlepiej w rosnącej kolejności.
  let headerIdx = -1
  let dayCols: Map<number, number> = new Map() // kolumna -> dzień
  rows.forEach((row, idx) => {
    const cols = new Map<number, number>()
    row.forEach((cell, col) => {
      const m = cell.match(/^(\d{1,2})(?:[.\s]|$)/)
      if (m) {
        const day = Number(m[1])
        if (day >= 1 && day <= 31 && !cols.has(col)) cols.set(col, day)
      }
    })
    const days = [...cols.values()]
    const increasing = days.every((d, i) => i === 0 || d > days[i - 1])
    if (cols.size >= 7 && increasing && cols.size > dayCols.size) {
      headerIdx = idx
      dayCols = cols
    }
  })

  if (headerIdx === -1) {
    return {
      employees: [], month, year, dayColumns: 0,
      debug: `wierszy w pliku: ${rows.length}, nie znaleziono nagłówka z datami`,
    }
  }

  const firstDayCol = Math.min(...dayCols.keys())
  const employees: GrafikEmployee[] = []

  for (const row of rows.slice(headerIdx + 1)) {
    const nameParts = row
      .slice(0, firstDayCol)
      .map((c) => c.trim())
      .filter((c) => c && !/^\d+$/.test(c))
    const name = nameParts.join(' ').replace(/\s+/g, ' ').trim()
    if (!name || !/[a-ząćęłńóśźż]/i.test(name)) continue
    if (HEADER_WORDS.some((w) => normalize(name).startsWith(w))) continue

    const shifts: GrafikShift[] = []
    dayCols.forEach((day, col) => {
      const raw = (row[col] || '').trim()
      if (!raw || raw === '-' || raw === '0') return
      shifts.push({ day, raw, ...parseShiftCell(raw) })
    })
    if (shifts.length) employees.push({ name, shifts })
  }

  return { employees, month, year, dayColumns: dayCols.size }
}

// Plik zapisany z przeglądarki (.mht/.mhtml) zawiera kilka części MIME:
// ramkę Excela, arkusz (sheet001.htm), style itd. Wybieramy część
// z największą tabelą i dekodujemy ją jako windows-1250.
export function decodeGrafikFile(buffer: ArrayBuffer, fileName = ''): string {
  const bytes = new Uint8Array(buffer)
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 2000))
  const isMhtml =
    /\.mht(ml)?$/i.test(fileName) ||
    head.includes('multipart/related') ||
    head.includes('Snapshot-Content-Location')
  if (isMhtml) {
    const raw = new TextDecoder('windows-1250').decode(bytes)
    const parts = raw.split(/------MultipartBoundary--[^\r\n]+/)
    let best = ''
    for (const part of parts) {
      const htmlStart = part.search(/<html[\s>]/i)
      if (htmlStart === -1) continue
      const html = part.slice(htmlStart)
      if (/<table[\s>]/i.test(html) && html.length > best.length) best = html
    }
    if (best) return best
  }
  // Zwykły HTML/CSV: wykryj kodowanie z meta albo znaków diakrytycznych
  const probe = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 4000))
  if (/windows-1250|iso-8859-2/i.test(probe)) {
    return new TextDecoder('windows-1250').decode(bytes)
  }
  return new TextDecoder('utf-8').decode(bytes)
}

const MONTH_ABBR: Record<string, number> = {
  sty: 0, lut: 1, mar: 2, kwi: 3, maj: 4, cze: 5,
  lip: 6, sie: 7, wrz: 8, paz: 9, lis: 10, gru: 11,
}

// Układ arkusza z grafiku (Excel HTML): tygodnie ułożone obok siebie,
// każdy blok to [nr, nazwisko i imię, dzień: zmiana/plan/wykonanie, ...],
// a w nagłówku daty w rodzaju "1.gru", "30.11".
function parseGallupLayout(
  rows: string[][],
  month?: number,
  year?: number,
): GrafikParseResult | null {
  let headerIdx = -1
  let dateCols = new Map<number, { day: number; month: number }>()
  rows.forEach((row, idx) => {
    const cols = new Map<number, { day: number; month: number }>()
    row.forEach((cell, col) => {
      const m = cell.trim().match(/^(\d{1,2})\.([a-ząćęłńóśźż]{3}|\d{1,2})$/i)
      if (!m) return
      const day = Number(m[1])
      const monthIdx = /^\d+$/.test(m[2])
        ? Number(m[2]) - 1
        : MONTH_ABBR[normalize(m[2])]
      if (day >= 1 && day <= 31 && monthIdx !== undefined && monthIdx >= 0 && monthIdx <= 11) {
        cols.set(col, { day, month: monthIdx })
      }
    })
    if (cols.size >= 7 && cols.size > dateCols.size) {
      headerIdx = idx
      dateCols = cols
    }
  })
  if (headerIdx === -1) return null

  const body = rows.slice(headerIdx + 1)
  // Kolumny z nazwiskami: dużo komórek "Nazwisko Imię" w wierszach poniżej
  const maxCol = Math.max(...rows.map((r) => r.length))
  const nameCols: number[] = []
  for (let col = 0; col < maxCol; col++) {
    let hits = 0
    for (const row of body) {
      const v = (row[col] || '').trim()
      if (/^[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż-]+\s+[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż-]+$/.test(v)) hits++
    }
    if (hits >= 5) nameCols.push(col)
  }
  if (!nameCols.length) return null

  const byName = new Map<string, Map<string, GrafikShift>>()
  for (const row of body) {
    nameCols.forEach((nameCol, blockIdx) => {
      const name = (row[nameCol] || '').trim()
      if (!/^[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż-]+\s+[A-ZĄĆĘŁŃÓŚŹŻ]/.test(name)) return
      // wiersz pracownika ma numer porządkowy przed nazwiskiem
      const nr = (row[nameCol - 1] || '').trim()
      if (nr && !/^\d+$/.test(nr)) return
      const nextNameCol = nameCols[blockIdx + 1] ?? Infinity
      if (!byName.has(name)) byName.set(name, new Map())
      const shifts = byName.get(name)!
      dateCols.forEach(({ day, month: shiftMonth }, col) => {
        if (col <= nameCol || col >= nextNameCol) return
        const raw = (row[col] || '').trim()
        if (!raw || raw === '0' || raw === '-') return
        const key = `${shiftMonth}-${day}`
        if (!shifts.has(key)) {
          shifts.set(key, {
            day,
            month: shiftMonth,
            raw,
            ...parseShiftCell(raw),
            planHours: (row[col + 1] || '').trim() || undefined,
            doneHours: (row[col + 2] || '').trim() || undefined,
          })
        }
      })
    })
  }

  const employees = [...byName.entries()]
    .map(([name, shifts]) => ({
      name,
      shifts: [...shifts.values()].sort(
        (a, b) => (a.month ?? 0) - (b.month ?? 0) || a.day - b.day,
      ),
    }))
    .filter((e) => e.shifts.length)
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'))

  if (!employees.length) return null
  // miesiąc główny = najczęstszy miesiąc w nagłówku
  const counts = new Map<number, number>()
  dateCols.forEach(({ month: m }) => counts.set(m, (counts.get(m) || 0) + 1))
  const mainMonth = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  return { employees, month: mainMonth ?? month, year, dayColumns: dateCols.size }
}
