// Ogólny parser arkusza grafiku (HTML z Excela / strona z tabelą / CSV / TSV).
// Szuka wiersza nagłówkowego z numerami dni miesiąca, a pod nim wierszy
// pracowników, których komórki w kolumnach dni zawierają zmiany
// (np. "8-16", "8:00-16:00", "8.00–16.30") albo kody (np. "W", "U").

export type GrafikShift = {
  day: number
  raw: string
  start?: string
  end?: string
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

  if (headerIdx === -1) return { employees: [], month, year, dayColumns: 0 }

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
