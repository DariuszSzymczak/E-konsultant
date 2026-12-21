import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { decodeGrafikFile, parseGrafik } from './grafikParser'
import { iconWeek, iconMonth, iconMeetings, iconCat, iconCatWalk, iconCatSit, iconCatClimb, iconCatFall, iconLogo, iconCatBeg } from './statIcons';

type DayEntry = {
  date: string // YYYY-MM-DD
  hours: number
  clients: number
}

const EMPLOYEE_KEY = 'e-konsultant-employee-v1'
const SUPABASE_URL = 'https://cbbqjnvqzerajuilhfjp.supabase.co'
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNiYnFqbnZxemVyYWp1aWxoZmpwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5MzEyNjYsImV4cCI6MjExMjUwNzI2Nn0.QG13wuKlhm6yj19u3I8cZayGf5SRBHw8pr0jjs9Y7hY'
const WEEKDAYS = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd']
const MONTHS = [
  'styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec',
  'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień',
]

function toKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function parseKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function addDays(d: Date, n: number): Date {
  const copy = new Date(d)
  copy.setDate(copy.getDate() + n)
  return copy
}

function mondayOf(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const dow = (copy.getDay() + 6) % 7 // poniedziałek = 0
  copy.setDate(copy.getDate() - dow)
  return copy
}


// Współczynnik: ilość spotkań / ilość godzin w danym dniu
function ratioOf(entry: DayEntry | undefined): number | null {
  if (!entry || entry.hours <= 0) return null
  return entry.clients / entry.hours
}
function formatRatio(r: number | null): string {
  return r === null ? '—' : r.toFixed(2).replace('.', ',')
}
function ratioClass(r: number | null): string {
  if (r === null) return 'ratio ratio-none'
  if (r > 0.8) return 'ratio ratio-good'
  if (r >= 0.5) return 'ratio ratio-mid'
  return 'ratio ratio-bad'
}
function ratioEmoji(r: number | null): string {
  if (r === null) return '😴'
  if (r > 1) return '🏆🎉'
  if (r > 0.8) return '😄'
  if (r >= 0.5) return '🙂'
  return '😢'
}
function RatioValue({ value, emoji = false }: { value: number | null; emoji?: boolean }) {
  return (
    <span className={ratioClass(value)}>
      {formatRatio(value)}{emoji ? ` ${ratioEmoji(value)}` : ''}
    </span>
  )
}

function LineChart({
  title,
  labels,
  values,
  highlightIndex,
}: {
  title: string
  labels: string[]
  values: number[]
  highlightIndex?: number
}) {
  const max = Math.max(1, ...values)
  const ticks = [max, (max * 2) / 3, max / 3, 0]
  const W = 600
  const H = 210
  const top = 22
  const bottom = 12
  const x = (i: number) => ((i + 0.5) / values.length) * W
  const y = (v: number) => top + (1 - v / max) * (H - top - bottom)
  const points = values.map((v, i) => `${x(i)},${y(v)}`).join(' ')
  return (
    <section className="card">
      <h2>{title}</h2>
      <div className="chart-wrap">
        <span className="chart-y-title">współczynnik spotkania / godziny</span>
        <div className="chart-y-axis" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} style={{ bottom: `calc(5.7% + ${(tick / max) * 83.8}%)` }}>
              {formatRatio(tick)}
            </span>
          ))}
        </div>
        <div className="line-chart">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={title}>
            {ticks.map((tick) => (
              <line
                key={tick} x1={0} x2={W} y1={y(tick)} y2={y(tick)}
                className="chart-gridline"
              />
            ))}
            <polyline points={points} className="chart-line" />
            {values.map((v, i) => (
              <g key={i}>
                <circle
                  cx={x(i)} cy={y(v)} r={i === highlightIndex ? 6 : 4}
                  className={`chart-point${i === highlightIndex ? ' today' : ''}`}
                >
                  <title>{`${labels[i]}: współczynnik ${formatRatio(v)}`}</title>
                </circle>
                {v > 0 && (
                  <text x={x(i)} y={y(v) - 10} textAnchor="middle" className={`chart-point-value ${ratioClass(v)}`}>
                    {formatRatio(v)}
                  </text>
                )}
              </g>
            ))}
          </svg>
          <div className={`chart-x-labels${labels.length > 14 ? ' dense' : ''}`}>
            {labels.map((label, i) => (
              <span key={`${label}-${i}`} className={i === highlightIndex ? 'today' : ''}>
                {label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}


type DbMonth = { year: number; month: number; employees: number }
type DbShift = {
  day: number
  raw: string
  start?: string
  end?: string
  planHours?: string
  doneHours?: string
}
type DbEmployee = { name: string; shifts: DbShift[] }

async function supabaseRpc<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  if (!r.ok) throw new Error(await r.text())
  return r.json() as Promise<T>
}

// Kotek chodzący po górnej krawędzi kafelki: chodzi, siada i śpi na zmianę.
// Dopiero gdy kursor albo palec na telefonie znajdzie się blisko kotka, ten
// siada przodem, żebrze o uwagę wielkimi oczami i podąża za nim z bliska.
// Inaczej kotek chodzi swoimi drogami i nie idzie w stronę dalekiego kursora.
function TileCat() {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<'walk' | 'sit' | 'sleep'>('sleep')
  const [mode, setMode] = useState<'cycle' | 'approach' | 'beg'>('cycle')
  const [x, setX] = useState(0)
  const [dir, setDir] = useState(1)
  const [walkMs, setWalkMs] = useState(0)
  const modeRef = useRef<'cycle' | 'approach' | 'beg'>('cycle')
  const xRef = useRef(0)

  const moveTo = (target: number) => {
    xRef.current = target
    setX(target)
  }
  const setModeBoth = (m: 'cycle' | 'approach' | 'beg') => {
    modeRef.current = m
    setMode(m)
  }

  useEffect(() => {
    let alive = true
    let timer = 0
    const rand = (min: number, max: number) => min + Math.random() * (max - min)
    const schedule = (fn: () => void, ms: number) => {
      timer = window.setTimeout(() => { if (alive) fn() }, ms)
    }
    const maxX = () => {
      const parent = wrapRef.current?.parentElement
      const catWidth = wrapRef.current?.clientWidth ?? 190
      // Kotek startuje 12 px od lewej krawędzi kafelki (left: 12px w CSS),
      // a na telefonie jest węższy, więc dojdzie bliżej prawej krawędzi.
      return Math.max(0, (parent?.clientWidth ?? 600) - catWidth - 24)
    }
    moveTo(Math.max(0, maxX() - 40))

    const sleep = () => {
      if (modeRef.current !== 'cycle') { schedule(sleep, 1000); return }
      setPhase('sleep')
      schedule(() => (Math.random() < 0.6 ? sit() : walk()), rand(6000, 10000))
    }
    const sit = () => {
      if (modeRef.current !== 'cycle') { schedule(sit, 1000); return }
      setPhase('sit')
      schedule(() => (Math.random() < 0.5 ? walk() : sleep()), rand(2800, 5200))
    }
    const walk = () => {
      if (modeRef.current !== 'cycle') { schedule(walk, 1000); return }
      const target = rand(10, Math.max(20, maxX()))
      const distance = Math.abs(target - xRef.current)
      if (distance < 60) { sit(); return }
      const duration = (distance / 46) * 1000
      setDir(target > xRef.current ? 1 : -1)
      setWalkMs(duration)
      setPhase('walk')
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (alive && modeRef.current === 'cycle') moveTo(target)
      }))
      schedule(() => (Math.random() < 0.55 ? sit() : sleep()), duration + 150)
    }
    schedule(walk, 3500)

    // Wykrywanie kursora albo palca w pobliżu kotka. Zdarzenia pointer
    // obejmują mysz na komputerze oraz dotknięcie i przeciąganie palcem
    // na telefonie, więc kotek podąża też za palcem — ale tylko z bliska.
    let lastCheck = 0
    const onPointer = (event: PointerEvent) => {
      const now = performance.now()
      if (event.type !== 'pointerdown' && now - lastCheck < 90) return
      lastCheck = now
      const el = wrapRef.current
      const parent = el?.parentElement
      if (!el || !parent) return
      const catRect = el.getBoundingClientRect()
      const catCenterX = catRect.left + catRect.width / 2
      const catCenterY = catRect.top + catRect.height / 2
      const dx = event.clientX - catCenterX
      const dy = event.clientY - catCenterY
      const parentRect = parent.getBoundingClientRect()
      const targetX = Math.min(
        Math.max(0, maxX()),
        Math.max(0, event.clientX - parentRect.left - 12 - catRect.width / 2),
      )

      if (Math.abs(dx) < 150 && Math.abs(dy) < 300) {
        // blisko kursora/palca — żebrze o uwagę i podąża za nim z bliska
        if (modeRef.current !== 'beg') setModeBoth('beg')
        if (Math.abs(targetX - xRef.current) > 6) {
          setWalkMs(500)
          moveTo(targetX)
        }
        return
      }
      // poza bliskim zasięgiem kotek chodzi swoimi drogami
      if (modeRef.current !== 'cycle') setModeBoth('cycle')
    }
    const onPointerEnd = (event: PointerEvent) => {
      // Po uniesieniu palca z ekranu kotek wraca do swoich spraw,
      // zamiast żebrać w miejscu bez końca.
      if (event.pointerType !== 'mouse' && modeRef.current !== 'cycle') {
        setModeBoth('cycle')
      }
    }
    window.addEventListener('pointermove', onPointer, { passive: true })
    window.addEventListener('pointerdown', onPointer, { passive: true })
    window.addEventListener('pointerup', onPointerEnd, { passive: true })
    window.addEventListener('pointercancel', onPointerEnd, { passive: true })

    return () => {
      alive = false
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('pointerup', onPointerEnd)
      window.removeEventListener('pointercancel', onPointerEnd)
    }
  }, [])

  const begging = mode === 'beg'
  const approaching = mode === 'approach'
  const src = begging
    ? iconCatBeg
    : approaching || phase === 'walk'
      ? iconCatWalk
      : phase === 'sit'
        ? iconCatSit
        : iconCat
  return (
    <div
      ref={wrapRef}
      className={`tile-cat ${begging ? 'tile-cat-beg' : approaching ? 'tile-cat-walk' : `tile-cat-${phase}`}`}
      style={{
        transform: `translateX(${x}px)`,
        transition:
          begging || approaching || phase === 'walk'
            ? `transform ${walkMs}ms ${approaching || phase === 'walk' ? 'linear' : 'cubic-bezier(.3,.7,.4,1)'}`
            : 'none',
      }}
      aria-hidden="true"
      title={begging ? 'Neko żebrze o uwagę' : 'Neko patroluje grafik'}
    >
      <img src={src} alt="" style={{ transform: begging ? undefined : `scaleX(${dir})` }} />
      {begging && <span className="beg-heart">♥</span>}
      {mode === 'cycle' && phase === 'sleep' && (
        <>
          <span className="zzz zzz-1">z</span>
          <span className="zzz zzz-2">z</span>
          <span className="zzz zzz-3">Z</span>
        </>
      )}
    </div>
  )
}

// Kotek wdrapujący się po lewej stronie ekranu: wspina się, spada i znowu się wdrapuje.
function ClimbingCat() {
  const [phase, setPhase] = useState<'climb' | 'hang' | 'fall' | 'land'>('climb')
  const [y, setY] = useState(0)
  const [ms, setMs] = useState(0)

  useEffect(() => {
    let alive = true
    let timer = 0
    const rand = (min: number, max: number) => min + Math.random() * (max - min)
    const schedule = (fn: () => void, delay: number) => {
      timer = window.setTimeout(() => { if (alive) fn() }, delay)
    }
    const climb = () => {
      const height = Math.min(window.innerHeight * 0.52, 520)
      const duration = rand(5200, 7200)
      setMs(duration)
      setPhase('climb')
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (alive) setY(-height)
      }))
      schedule(hang, duration + 100)
    }
    const hang = () => {
      setPhase('hang')
      schedule(fall, rand(700, 1600))
    }
    const fall = () => {
      setMs(650)
      setPhase('fall')
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (alive) setY(0)
      }))
      schedule(land, 720)
    }
    const land = () => {
      setPhase('land')
      schedule(climb, rand(1600, 3000))
    }
    schedule(climb, 600)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [])

  const src = phase === 'fall' ? iconCatFall : phase === 'land' ? iconCatSit : iconCatClimb
  return (
    <div
      className={`climbing-cat climbing-cat-${phase}`}
      style={{
        transform: `translateY(${y}px)`,
        transition:
          phase === 'climb'
            ? `transform ${ms}ms cubic-bezier(.45,.05,.55,.95)`
            : phase === 'fall'
              ? `transform ${ms}ms cubic-bezier(.55,0,.85,.4)`
              : 'none',
      }}
      aria-hidden="true"
      title="Neko się wdrapuje"
    >
      <img src={src} alt="" />
    </div>
  )
}


// Przycisk instalacji PWA — pokazuje się, gdy przeglądarka pozwala zainstalować apkę.
function InstallButton() {
  const [promptEvent, setPromptEvent] = useState<Event | null>(null)
  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault()
      setPromptEvent(event)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])
  if (!promptEvent) return null
  return (
    <button
      type="button"
      className="install-button"
      onClick={async () => {
        const e = promptEvent as Event & { prompt: () => Promise<void> }
        await e.prompt()
        setPromptEvent(null)
      }}
    >
      📲 Zainstaluj aplikację
    </button>
  )
}

function GrafikDownload({
  onImport,
  onEmployeeChange,
  onStripChange,
  token,
  role,
  lockedEmployee,
  onPersonSession,
}: {
  onImport: (entries: DayEntry[]) => Promise<void>
  onEmployeeChange: (name: string) => void
  onStripChange: (strip: { today: string; next: string | null } | null) => void
  lockedEmployee: string
  onPersonSession: (s: Session) => void
  token: string
  role: string
}) {
  const today = new Date()
  const [months, setMonths] = useState<DbMonth[]>([])
  const [monthKey, setMonthKey] = useState('')
  const [employees, setEmployees] = useState<DbEmployee[]>([])
  const [employee, setEmployee] = useState('')
  const [nameSearch, setNameSearch] = useState('')
  const [listOpen, setListOpen] = useState(false)
  const [activeIdx, setActiveIdx] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [imported, setImported] = useState<string | null>(null)
  const [uploadMsg, setUploadMsg] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const [selYear, selMonth] = monthKey
    ? monthKey.split('-').map(Number)
    : [today.getFullYear(), today.getMonth()]

  async function loadMonths(preferKey?: string) {
    const data = await supabaseRpc<DbMonth[]>('get_e_konsultant_months', { p_token: token })
    setMonths(data)
    const currentKey = `${today.getFullYear()}-${today.getMonth()}`
    const keys = data.map((m) => `${m.year}-${m.month}`)
    setMonthKey(
      preferKey && keys.includes(preferKey)
        ? preferKey
        : keys.includes(currentKey)
          ? currentKey
          : (keys[keys.length - 1] ?? ''),
    )
    return data
  }

  useEffect(() => {
    loadMonths()
      .catch(() => setError('Nie udało się pobrać grafiku z bazy. Odśwież stronę.'))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!monthKey) {
      setEmployees([])
      return
    }
    let cancelled = false
    supabaseRpc<
      {
        employee: string
        day: number
        raw: string
        shift_start: string | null
        shift_end: string | null
        plan_hours: string | null
        done_hours: string | null
      }[]
    >('get_e_konsultant_schedule', { p_token: token, p_year: selYear, p_month: selMonth })
      .then((rows) => {
        if (cancelled) return
        const byName = new Map<string, DbShift[]>()
        for (const row of rows) {
          if (!byName.has(row.employee)) byName.set(row.employee, [])
          byName.get(row.employee)!.push({
            day: row.day,
            raw: row.raw,
            start: row.shift_start ?? undefined,
            end: row.shift_end ?? undefined,
            planHours: row.plan_hours ?? undefined,
            doneHours: row.done_hours ?? undefined,
          })
        }
        const list = [...byName.entries()]
          .map(([name, shifts]) => ({ name, shifts: shifts.sort((a, b) => a.day - b.day) }))
          .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
        setEmployees(list)
        // Pamiętaj ostatnio wybraną osobę na tym urządzeniu: po powrocie
        // i przy zmianie miesiąca jej plan pokazuje się od razu, bez szukania.
        const remembered = lockedEmployee || (localStorage.getItem(EMPLOYEE_KEY) ?? '')
        if (remembered && list.some((e) => e.name === remembered)) {
          setEmployee(remembered)
          setNameSearch(remembered)
        } else {
          setEmployee('')
          setNameSearch('')
        }
        setImported(null)
      })
      .catch(() => {
        if (!cancelled) setError('Nie udało się pobrać grafiku tego miesiąca z bazy.')
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthKey])

  async function handleUpload(file: File | undefined) {
    if (!file) return
    setSaving(true)
    setUploadMsg(null)
    setError('')
    try {
      const content = decodeGrafikFile(await file.arrayBuffer(), file.name)
      const result = parseGrafik(content, file.name)
      if (!result.employees.length) {
        setUploadMsg(
          /sheet\d+\.htm|_pliki\/|<frameset/i.test(content)
            ? '⚠️ To sama ramka Excela (.htm) bez tabeli. Wgraj stronę zapisaną jako jeden plik .mht albo plik sheet001.htm z folderu „_pliki”.'
            : `⚠️ Nie rozpoznano tabeli pracowników w tym pliku${result.debug ? ` (${result.debug})` : ''}.`,
        )
        return
      }
      const baseMonth = result.month ?? today.getMonth()
      const baseYear = result.year ?? today.getFullYear()
      const rows: Record<string, unknown>[] = []
      for (const emp of result.employees) {
        for (const s of emp.shifts) {
          const m = s.month ?? baseMonth
          const y = baseMonth === 0 && m === 11 ? baseYear - 1
            : baseMonth === 11 && m === 0 ? baseYear + 1
            : baseYear
          rows.push({
            year: y,
            month: m,
            employee: emp.name,
            day: s.day,
            raw: s.raw,
            shift_start: s.start ?? null,
            shift_end: s.end ?? null,
            plan_hours: s.planHours ?? null,
            done_hours: s.doneHours ?? null,
          })
        }
      }
      const saved = await supabaseRpc<number>('save_e_konsultant_schedule', {
        p_token: token,
        p_rows: rows,
      })
      const monthNames = [...new Set(rows.map((r) => `${MONTHS[r.month as number]} ${r.year}`))]
      setUploadMsg(
        `✓ Zapisano do bazy: ${saved} wpisów, ${result.employees.length} pracowników ` +
          `(${monthNames.join(', ')}). Zespół widzi już te dane bez wgrywania pliku.`,
      )
      await loadMonths(`${baseYear}-${baseMonth}`)
    } catch {
      setUploadMsg('⚠️ Nie udało się zapisać grafiku do bazy. Sprawdź, czy jesteś zalogowany jako admin, i spróbuj ponownie.')
    } finally {
      setSaving(false)
    }
  }

  const normalizeName = (s: string) =>
    s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l')
  const filteredEmployees = employees.filter((e) => {
    const query = normalizeName(nameSearch.trim())
    if (!query) return true
    const name = normalizeName(e.name)
    return query.split(/\s+/).every((part) => name.includes(part))
  })

  useEffect(() => {
    onEmployeeChange(employee)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employee])

  function chooseEmployee(name: string) {
    localStorage.setItem(EMPLOYEE_KEY, name)
    setEmployee(name)
    setNameSearch(name)
    setListOpen(false)
    setImported(null)
  }

  // Pierwsze logowanie osoby (konto zespołowe): graybox z ustawieniem własnego hasła.
  const [personsWithPassword, setPersonsWithPassword] = useState<string[]>([])
  const [resetPerson, setResetPerson] = useState('')
  useEffect(() => {
    if (role !== 'admin') return
    supabaseRpc<{ employee: string; has_password: boolean }[]>('get_e_konsultant_persons', {})
      .then((rows) => setPersonsWithPassword((rows ?? []).filter((r) => r.has_password).map((r) => r.employee)))
      .catch(() => setPersonsWithPassword([]))
  }, [role, uploadMsg])

  async function resetPassword() {
    if (!resetPerson) return
    if (!window.confirm(`Zresetować hasło osoby ${resetPerson}? Ustawi nowe przy kolejnym wejściu przez login zespołu.`)) return
    try {
      await supabaseRpc<boolean>('reset_e_konsultant_person_password', { p_token: token, p_employee: resetPerson })
      setPersonsWithPassword((prev) => prev.filter((n) => n !== resetPerson))
      setUploadMsg(`✓ Hasło osoby ${resetPerson} zresetowane. Przy kolejnym wejściu przez login zespołu ustawi nowe.`)
      setResetPerson('')
    } catch {
      setUploadMsg('⚠️ Nie udało się zresetować hasła.')
    }
  }

  const [showSetPassword, setShowSetPassword] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [newPassword2, setNewPassword2] = useState('')
  const [setPasswordError, setSetPasswordError] = useState('')
  const dismissedForRef = useRef('')
  useEffect(() => {
    if (role === 'team' && employee && dismissedForRef.current !== employee) {
      setShowSetPassword(true)
    } else {
      setShowSetPassword(false)
    }
  }, [employee, role])

  async function submitSetPassword(e: React.FormEvent) {
    e.preventDefault()
    if (newPassword.length < 4) { setSetPasswordError('Hasło musi mieć co najmniej 4 znaki.'); return }
    if (newPassword !== newPassword2) { setSetPasswordError('Hasła nie są takie same.'); return }
    setSaving(true)
    setSetPasswordError('')
    try {
      const result = await supabaseRpc<{ role: string; token: string; employee: string } | null>(
        'set_e_konsultant_person_password',
        { p_token: token, p_employee: employee, p_password: newPassword },
      )
      if (result?.token) {
        setShowSetPassword(false)
        onPersonSession({
          token: result.token,
          role: result.role,
          employee: result.employee,
          until: Date.now() + 30 * 24 * 60 * 60 * 1000,
        })
      } else {
        setSetPasswordError('Nie udało się ustawić hasła — może ta osoba ma już własne hasło. Wyloguj się i zaloguj jako ta osoba.')
      }
    } catch {
      setSetPasswordError('Nie udało się połączyć z bazą. Spróbuj ponownie.')
    } finally {
      setSaving(false)
    }
  }

  const selected = employees.find((e) => e.name === employee)
  const timedShifts = selected?.shifts.filter((s) => s.start && s.end) ?? []
  const isCurrentMonth =
    selYear === today.getFullYear() && selMonth === today.getMonth()
  const todayShift = isCurrentMonth
    ? selected?.shifts.find((s) => s.day === today.getDate())
    : undefined
  const nextShift = isCurrentMonth
    ? selected?.shifts.find((s) => s.day > today.getDate() && s.start && s.end)
    : undefined
  const shiftLabel = (s: DbShift | undefined) =>
    s ? (s.start && s.end ? `${s.start.replace(':00', '')}–${s.end.replace(':00', '')}` : s.raw) : 'brak zmiany'


  // Pasek Dziś / Następna zmiana pokazuje się na górze strony, pod nagłówkiem
  useEffect(() => {
    if (selected && isCurrentMonth) {
      onStripChange({
        today: shiftLabel(todayShift),
        next: nextShift ? `${nextShift.day} ${MONTHS[selMonth]} ${shiftLabel(nextShift)}` : null,
      })
    } else {
      onStripChange(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employee, monthKey, employees])

  async function importShifts() {
    if (!selected) return
    const entries: DayEntry[] = timedShifts.map((s) => {
      const date = `${selYear}-${String(selMonth + 1).padStart(2, '0')}-${String(s.day).padStart(2, '0')}`
      const [sh, sm] = s.start!.split(':').map(Number)
      const [eh, em] = s.end!.split(':').map(Number)
      let hours = eh + em / 60 - (sh + sm / 60)
      if (hours < 0) hours += 24
      return { date, hours: Math.round(hours * 100) / 100, clients: 0 }
    })
    try {
      await onImport(entries)
      setImported(
        `Wgrano godziny z grafiku do bazy: ${entries.length} dni, ${selected.name}, ` +
          `${MONTHS[selMonth]} ${selYear}. Spotkania wpisane wcześniej zostały zachowane.`,
      )
    } catch {
      setImported('Nie udało się zapisać godzin w bazie. Spróbuj ponownie.')
    }
  }


  // Godziny z grafiku uzupełniają się same po wybraniu osoby (i zmianie miesiąca),
  // bez przycisku. Wpisane wcześniej spotkania i godziny są zachowywane.
  const autoImportedRef = useRef('')
  useEffect(() => {
    if (!selected || timedShifts.length === 0) return
    const key = `${selected.name}|${monthKey}`
    if (autoImportedRef.current === key) return
    autoImportedRef.current = key
    void importShifts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employee, monthKey, employees])

  const printWeeks = (() => {
    const first = new Date(selYear, selMonth, 1)
    const start = mondayOf(first)
    const shiftByDay = new Map((selected?.shifts ?? []).map((s) => [s.day, s]))
    const cells = Array.from({ length: 42 }, (_, i) => {
      const date = addDays(start, i)
      return {
        date,
        inMonth: date.getMonth() === selMonth,
        shift: date.getMonth() === selMonth ? shiftByDay.get(date.getDate()) : undefined,
      }
    })
    // utnij ostatni tydzień, jeśli cały jest z następnego miesiąca
    const weeks = Array.from({ length: 6 }, (_, w) => cells.slice(w * 7, w * 7 + 7))
    return weeks.filter((week) => week.some((c) => c.inMonth))
  })()

  return (
    <section className="card grafik">
      <TileCat />
      <h2>⬇ Grafik NN — dane z bazy</h2>
      {role === 'admin' ? (
        <>
          <p className="hint">
            Jesteś zalogowany jako admin — tylko Ty możesz wgrać arkusz grafiku.
            Otwórz stronę grafiku, zaloguj się, kliknij miesiąc przy NN, zapisz stronę
            jako jeden plik (.mht) i wgraj go tutaj: wszystkie osoby i miesiące z pliku
            zapiszą się do bazy, a zespół zobaczy je od razu, bez wgrywania czegokolwiek.
          </p>
          <div className="actions">
            <a
              className="primary grafik-open" href="https://grafik2.galluppolska.pl/"
              target="_blank" rel="noreferrer"
            >
              Otwórz stronę grafiku
            </a>
            <label className="grafik-upload">
              {saving ? 'Zapisuję do bazy…' : 'Wgraj arkusz do bazy'}
              <input
                type="file" accept=".html,.htm,.mht,.mhtml,.xls,.xlsx,.csv,.txt,*/*"
                disabled={saving}
                onChange={(e) => handleUpload(e.target.files?.[0])}
              />
            </label>
          </div>
          {personsWithPassword.length > 0 && (
            <div className="actions">
              <select value={resetPerson} onChange={(e) => setResetPerson(e.target.value)} aria-label="Osoba do resetu hasła">
                <option value="">— reset hasła osoby —</option>
                {personsWithPassword.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <button type="button" onClick={() => void resetPassword()} disabled={!resetPerson}>
                Resetuj hasło
              </button>
            </div>
          )}
          {uploadMsg && <p className="grafik-ok">{uploadMsg}</p>}
        </>
      ) : (
        <p className="hint">
          Grafik wgrywa do bazy admin — Ty tylko wybierasz miesiąc i osobę,
          a dane pobierają się z bazy automatycznie.
        </p>
      )}

      {loading && <p className="hint">Pobieram grafik z bazy…</p>}
      {error && <p className="grafik-error">{error}</p>}
      {!loading && months.length === 0 && (
        <p className="hint">
          Baza grafiku jest jeszcze pusta — admin musi wgrać pierwszy arkusz.
        </p>
      )}

      {months.length > 0 && (
        <div className="grafik-extract">
          <div className="grafik-creds">
            <label>
              Miesiąc (z bazy)
              <select value={monthKey} onChange={(e) => setMonthKey(e.target.value)}>
                {months.map((m) => (
                  <option key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>
                    {MONTHS[m.month]} {m.year} ({m.employees} os.)
                  </option>
                ))}
              </select>
            </label>
            {lockedEmployee ? (
              <div className="employee-search">
                <label>
                  Pracownik
                  <input type="text" value={lockedEmployee} readOnly />
                </label>
              </div>
            ) : (
            <div className="employee-search">
              <label>
                Pracownik — wpisz imię lub nazwisko
                <input
                  type="search" value={nameSearch} autoComplete="off"
                  placeholder="zacznij pisać, np. kow…"
                  onFocus={() => setListOpen(true)}
                  onBlur={() => window.setTimeout(() => setListOpen(false), 150)}
                  onChange={(e) => {
                    setNameSearch(e.target.value)
                    setEmployee('')
                    setImported(null)
                    setActiveIdx(0)
                    setListOpen(true)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault()
                      setListOpen(true)
                      setActiveIdx((i) => Math.min(i + 1, filteredEmployees.length - 1))
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault()
                      setActiveIdx((i) => Math.max(i - 1, 0))
                    } else if (e.key === 'Enter' && listOpen && filteredEmployees[activeIdx]) {
                      e.preventDefault()
                      chooseEmployee(filteredEmployees[activeIdx].name)
                    } else if (e.key === 'Escape') {
                      setListOpen(false)
                    }
                  }}
                />
              </label>
              {listOpen && (
                <ul className="employee-list">
                  {filteredEmployees.length === 0 && (
                    <li className="employee-empty">Brak osób pasujących do „{nameSearch}”</li>
                  )}
                  {filteredEmployees.map((e, i) => (
                    <li key={e.name}>
                      <button
                        type="button"
                        className={i === activeIdx ? 'active' : ''}
                        onMouseEnter={() => setActiveIdx(i)}
                        onMouseDown={(ev) => {
                          ev.preventDefault()
                          chooseEmployee(e.name)
                        }}
                      >
                        <span>{e.name}</span>
                        <span className="employee-count">{e.shifts.length} wpisów</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            )}
          </div>
          {selected && (
            <ul className="schedule">
              {selected.shifts.map((s) => (
                <li key={s.day}>
                  <strong>{s.day} {MONTHS[selMonth]}</strong>
                  <span>{s.start && s.end ? `${s.start}–${s.end}` : s.raw}</span>
                  {(s.planHours || s.doneHours) && (
                    <span className="hint">
                      plan {s.planHours || '—'} h · wykonanie {s.doneHours || '—'} h
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {selected && (
            <div className="actions">
              <button
                type="button" className="print-button"
                onClick={() => window.print()}
              >
                🖨 Wydrukuj grafik
              </button>
            </div>
          )}
          {selected && timedShifts.length < selected.shifts.length && (
            <p className="hint">
              Do kalendarza trafiają tylko wpisy z godzinami (np. 8:00–16:00).
              Kody bez godzin, np. wolne czy urlop, widać na liście powyżej,
              ale nie są wpisywane jako zmiany.
            </p>
          )}
          {imported && <p className="grafik-ok">✓ {imported}</p>}
          {showSetPassword && employee && (
            <div className="graybox-overlay" role="dialog" aria-modal="true">
              <form className="graybox" onSubmit={(e) => void submitSetPassword(e)}>
                <h3>To Twoje pierwsze logowanie 👋</h3>
                <p>
                  Cześć, <strong>{employee}</strong>! Ustaw własne hasło — od teraz będziesz
                  logować się nim jako Ty, a Twój grafik i spotkania będą zabezpieczone
                  przed podglądaniem i zmienianiem przez innych.
                </p>
                <label>
                  Nowe hasło
                  <input type="password" value={newPassword} autoComplete="new-password" autoFocus
                    onChange={(e) => setNewPassword(e.target.value)} required />
                </label>
                <label>
                  Powtórz hasło
                  <input type="password" value={newPassword2} autoComplete="new-password"
                    onChange={(e) => setNewPassword2(e.target.value)} required />
                </label>
                {setPasswordError && <p className="grafik-error">{setPasswordError}</p>}
                <div className="actions">
                  <button type="submit" className="primary" disabled={saving}>
                    {saving ? 'Zapisuję…' : 'Ustaw hasło'}
                  </button>
                  <button type="button" onClick={() => {
                    dismissedForRef.current = employee
                    setShowSetPassword(false)
                  }}>
                    Później
                  </button>
                </div>
              </form>
            </div>
          )}
          {selected && (
            <div className="print-sheet">
                <table className="print-calendar">
                  <thead>
                    <tr>{WEEKDAYS.map((d) => <th key={d}>{d}</th>)}</tr>
                  </thead>
                  <tbody>
                    {printWeeks.map((week, wi) => (
                      <tr key={wi}>
                        {week.map((cell, ci) => (
                          <td key={ci} className={cell.inMonth ? '' : 'outside'}>
                            <span className="print-day">{cell.date.getDate()}</span>
                            {cell.shift && (
                              <span className="print-shift">
                                {cell.shift.start && cell.shift.end
                                  ? `${cell.shift.start}–${cell.shift.end}`
                                  : cell.shift.raw}
                              </span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className="print-list">
                  {selected.shifts.map((s) => (
                    <li key={s.day}>
                      <strong>
                        {new Date(selYear, selMonth, s.day).toLocaleDateString('pl-PL', {
                          weekday: 'short', day: 'numeric', month: 'short',
                        })}
                      </strong>
                      <span>{s.start && s.end ? `${s.start}–${s.end}` : s.raw}</span>
                    </li>
                  ))}
                </ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

const AUTH_KEY = 'e-konsultant-auth-v1'

type Session = { token: string; role: string; until: number; employee?: string }

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(AUTH_KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as Session
    return s.token && s.until > Date.now() ? s : null
  } catch {
    return null
  }
}

function LoginGate({ onSuccess }: { onSuccess: (s: Session) => void }) {
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [persons, setPersons] = useState<{ employee: string; has_password: boolean }[]>([])
  const [person, setPerson] = useState('')
  const [personPassword, setPersonPassword] = useState('')
  const [personError, setPersonError] = useState('')

  useEffect(() => {
    supabaseRpc<{ employee: string; has_password: boolean }[]>('get_e_konsultant_persons', {})
      .then((rows) => setPersons(rows ?? []))
      .catch(() => setPersons([]))
  }, [])

  async function submitPerson(e: React.FormEvent) {
    e.preventDefault()
    if (!person) { setPersonError('Wybierz swoją osobę z listy.'); return }
    setBusy(true)
    setPersonError('')
    try {
      const result = await supabaseRpc<{ role: string; token: string; employee: string } | null>(
        'login_e_konsultant_person',
        { p_employee: person, p_password: personPassword },
      )
      if (result?.token) {
        const session: Session = {
          token: result.token,
          role: result.role,
          employee: result.employee,
          until: Date.now() + 30 * 24 * 60 * 60 * 1000,
        }
        localStorage.setItem(AUTH_KEY, JSON.stringify(session))
        localStorage.setItem(EMPLOYEE_KEY, result.employee)
        onSuccess(session)
      } else {
        setPersonError('Nieprawidłowe hasło dla tej osoby.')
      }
    } catch {
      setPersonError('Nie udało się połączyć z bazą. Sprawdź internet i spróbuj ponownie.')
    } finally {
      setBusy(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await supabaseRpc<{ role: string; token: string } | null>(
        'login_e_konsultant',
        { p_login: login.trim(), p_password: password },
      )
      if (result?.token) {
        const session: Session = {
          token: result.token,
          role: result.role,
          until: Date.now() + 30 * 24 * 60 * 60 * 1000,
        }
        localStorage.setItem(AUTH_KEY, JSON.stringify(session))
        onSuccess(session)
      } else {
        setError('Nieprawidłowy login lub hasło.')
      }
    } catch {
      setError('Nie udało się połączyć z bazą. Sprawdź internet i spróbuj ponownie.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="login-page">
      <form className="card login-card" onSubmit={submit}>
        <div className="logo-mark login-logo" aria-hidden="true">
          <img src={iconLogo} alt="" className="logo-img" />
        </div>
        <h1>E-Konsultant</h1>
        <p className="hint">Zaloguj się, aby zobaczyć grafik.</p>
        {persons.some((p) => p.has_password) && (
          <>
            <label>
              Twoja osoba
              <select value={person} onChange={(e) => setPerson(e.target.value)}>
                <option value="">— wybierz siebie z listy —</option>
                {persons.filter((p) => p.has_password).map((p) => (
                  <option key={p.employee} value={p.employee}>{p.employee}</option>
                ))}
              </select>
            </label>
            <label>
              Twoje hasło
              <input
                type="password" value={personPassword} autoComplete="current-password"
                onChange={(e) => setPersonPassword(e.target.value)}
              />
            </label>
            {personError && <p className="grafik-error">{personError}</p>}
            <button type="button" className="primary login-button" disabled={busy} onClick={(e) => void submitPerson(e)}>
              {busy ? 'Sprawdzam…' : 'Zaloguj się jako ja'}
            </button>
            <p className="hint login-divider">Jesteś po raz pierwszy? Zaloguj się loginem zespołu poniżej i wybierz swoją osobę — ustawisz własne hasło.</p>
          </>
        )}
        <label>
          Login zespołu
          <input
            type="text" value={login} autoComplete="username" autoFocus
            onChange={(e) => setLogin(e.target.value)} required
          />
        </label>
        <label>
          Hasło zespołu
          <input
            type="password" value={password} autoComplete="current-password"
            onChange={(e) => setPassword(e.target.value)} required
          />
        </label>
        {error && <p className="grafik-error">{error}</p>}
        <button type="submit" className="primary login-button" disabled={busy}>
          {busy ? 'Sprawdzam…' : 'Zaloguj się'}
        </button>
      </form>
    </main>
  )
}

export default function App() {
  const [session, setSession] = useState<Session | null>(loadSession)
  if (!session) return <LoginGate onSuccess={setSession} />
  return (
    <MainApp
      session={session}
      onSessionChange={setSession}
      onLogout={() => {
        localStorage.removeItem(AUTH_KEY)
        setSession(null)
      }}
    />
  )
}

function MainApp({ session, onLogout, onSessionChange }: { session: Session; onLogout: () => void; onSessionChange: (s: Session) => void }) {
  const today = useMemo(() => new Date(), [])
  const [employee, setEmployee] = useState('')
  const [entries, setEntries] = useState<Record<string, DayEntry>>({})
  const [statsLoading, setStatsLoading] = useState(false)
  const [viewYear, setViewYear] = useState(today.getFullYear())
  const [viewMonth, setViewMonth] = useState(today.getMonth())
  const [selected, setSelected] = useState<string>(toKey(today))

  const [hours, setHours] = useState('')
  const [clients, setClients] = useState('')
  const [saveMsg, setSaveMsg] = useState('')
  const [strip, setStrip] = useState<{ today: string; next: string | null } | null>(null)
  const [ratioDay, setRatioDay] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Statystyki wybranej osoby z bazy — dostępne z dowolnego komputera
  useEffect(() => {
    if (!employee) {
      setEntries({})
      return
    }
    let cancelled = false
    setStatsLoading(true)
    supabaseRpc<{ day: string; meetings: number; hours: number }[]>('get_e_konsultant_stats', {
      p_token: session.token,
      p_employee: employee,
    })
      .then((rows) => {
        if (cancelled) return
        const map: Record<string, DayEntry> = {}
        for (const row of rows ?? []) {
          map[row.day] = { date: row.day, hours: Number(row.hours) || 0, clients: Number(row.meetings) || 0 }
        }
        setEntries(map)
      })
      .catch(() => {
        if (!cancelled) setSaveMsg('Nie udało się pobrać statystyk z bazy.')
      })
      .finally(() => {
        if (!cancelled) setStatsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [employee, session.token])

  useEffect(() => {
    const entry = entries[selected]
    setHours(entry ? String(entry.hours || '') : '')
    setClients(entry ? String(entry.clients || '') : '')
    setSaveMsg('')
  }, [selected, entries])

  const calendarDays = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1)
    const start = mondayOf(first)
    return Array.from({ length: 42 }, (_, i) => addDays(start, i))
  }, [viewYear, viewMonth])

  const weekDays = useMemo(() => {
    const monday = mondayOf(parseKey(selected))
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  }, [selected])

  const currentWeekDays = useMemo(() => {
    const monday = mondayOf(today)
    return Array.from({ length: 6 }, (_, i) => addDays(monday, i))
  }, [today])

  const monthDays = useMemo(() => {
    const count = new Date(viewYear, viewMonth + 1, 0).getDate()
    return Array.from({ length: count }, (_, i) => new Date(viewYear, viewMonth, i + 1))
  }, [viewYear, viewMonth])

  const sum = (days: Date[]) =>
    days.reduce(
      (acc, d) => {
        const e = entries[toKey(d)]
        return {
          hours: acc.hours + (e?.hours || 0),
          clients: acc.clients + (e?.clients || 0),
        }
      },
      { hours: 0, clients: 0 },
    )

  const weekSum = sum(weekDays)
  const monthSum = sum(monthDays)
  // Przepracowane = dni do dziś włącznie; wszystkie = cały okres z grafiku
  const workedSum = (days: Date[]) => sum(days.filter((d) => toKey(d) <= toKey(today)))
  const weekWorked = workedSum(weekDays)
  const monthWorked = workedSum(monthDays)
  const perHour = monthWorked.hours > 0 ? monthWorked.clients / monthWorked.hours : null
  const fmtHours = (h: number) => (Math.round(h * 100) / 100).toString().replace('.', ',')



  // Najwyższe współczynniki i wczorajszy, do kafelki na górze strony
  const bestRatio = (days: Date[]) => {
    let best: { day: Date; ratio: number } | null = null
    for (const d of days) {
      const r = ratioOf(entries[toKey(d)])
      if (r !== null && (best === null || r > best.ratio)) best = { day: d, ratio: r }
    }
    return best
  }
  const currentMonthDays = useMemo(() => {
    const count = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()
    return Array.from({ length: count }, (_, i) => new Date(today.getFullYear(), today.getMonth(), i + 1))
  }, [today])
  const bestMonth = bestRatio(currentMonthDays)
  const bestWeek = bestRatio(currentWeekDays)
  const yesterdayRatio = ratioOf(entries[toKey(addDays(today, -1))])
  const dayLabel = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`

  function changeMonth(delta: number) {
    const next = new Date(viewYear, viewMonth + delta, 1)
    setViewYear(next.getFullYear())
    setViewMonth(next.getMonth())
  }

  async function saveDay() {
    if (!employee) {
      setSaveMsg('Najpierw wybierz imię i nazwisko w sekcji grafiku poniżej.')
      return
    }
    const entry: DayEntry = {
      date: selected,
      hours: Math.max(0, Number(hours.replace(',', '.')) || 0),
      clients: Math.max(0, Math.round(Number(clients) || 0)),
    }
    setSaving(true)
    try {
      const ok = await supabaseRpc<boolean>('save_e_konsultant_stat', {
        p_token: session.token,
        p_employee: employee,
        p_day: entry.date,
        p_meetings: entry.clients,
        p_hours: entry.hours,
      })
      if (!ok) throw new Error('save rejected')
      setEntries((prev) => {
        const next = { ...prev }
        if (entry.hours === 0 && entry.clients === 0) delete next[entry.date]
        else next[entry.date] = entry
        return next
      })
      setSaveMsg(`Zapisano w bazie ✓ ${employee}, ${entry.clients} spotkań, ${entry.hours} h.`)
    } catch {
      setSaveMsg('Nie udało się zapisać w bazie. Spróbuj ponownie.')
    } finally {
      setSaving(false)
    }
  }

  async function deleteDay() {
    setHours('')
    setClients('')
    if (!employee) return
    setSaving(true)
    try {
      await supabaseRpc<boolean>('save_e_konsultant_stat', {
        p_token: session.token,
        p_employee: employee,
        p_day: selected,
        p_meetings: 0,
        p_hours: 0,
      })
      setEntries((prev) => {
        const copy = { ...prev }
        delete copy[selected]
        return copy
      })
      setSaveMsg('Usunięto wpis z bazy.')
    } catch {
      setSaveMsg('Nie udało się usunąć wpisu z bazy.')
    } finally {
      setSaving(false)
    }
  }

  async function importToDb(imported: DayEntry[]) {
    if (!employee) throw new Error('no employee')
    const merged = imported.map((entry) => {
      const existing = entries[entry.date]
      return existing
        ? { ...entry, clients: existing.clients, hours: existing.hours || entry.hours }
        : entry
    })
    const count = await supabaseRpc<number>('save_e_konsultant_stats_bulk', {
      p_token: session.token,
      p_employee: employee,
      p_rows: merged.map((e) => ({ day: e.date, meetings: e.clients, hours: e.hours })),
    })
    if (!count) throw new Error('bulk save rejected')
    setEntries((prev) => {
      const next = { ...prev }
      for (const entry of merged) next[entry.date] = entry
      return next
    })
  }

  const selectedDate = parseKey(selected)

  return (
    <main className="app">
      <ClimbingCat />
      <header className="header">
        <div className="logo-mark" aria-hidden="true">
          <img src={iconLogo} alt="" className="logo-img" />
        </div>
        <div>
          <h1>E-Konsultant</h1>
          <p>Grafik pracy, godziny i umówione spotkania — wszystko w jednym miejscu.</p>
        </div>
        <InstallButton />
        <button type="button" className="logout-button" onClick={onLogout}>Wyloguj</button>
      </header>

      {strip && (
        <div className="today-strip today-strip-top">
          <span>
            <strong>Dziś</strong> {strip.today}
          </span>
          {strip.next && (
            <span>
              <strong>Następna: {strip.next}</strong>
            </span>
          )}
        </div>
      )}

      <section className="ratio-tile" aria-label="Współczynniki spotkań do godzin">
        <div className="ratio-row">
          <span>Najwyższy współczynnik w tym miesiącu{bestMonth ? ` — ${dayLabel(bestMonth.day)}` : ''}</span>
          <RatioValue value={bestMonth?.ratio ?? null} emoji />
        </div>
        <div className="ratio-row">
          <span>Najwyższy współczynnik w tym tygodniu{bestWeek ? ` — ${dayLabel(bestWeek.day)}` : ''}</span>
          <RatioValue value={bestWeek?.ratio ?? null} emoji />
        </div>
        <div className="ratio-row">
          <span>Współczynnik ze wczoraj</span>
          <RatioValue value={yesterdayRatio} emoji />
        </div>
      </section>

      <section className="summary">
        <div className="card stat stat-blue">
          <img className="stat-icon-img" src={iconWeek} alt="" />
          <span>Tydzień</span>
          <strong>{fmtHours(weekWorked.hours)}/{fmtHours(weekSum.hours)} h</strong><span className="stat-sub">{weekWorked.clients} spotkań</span>
        </div>
        <div className="card stat stat-green">
          <img className="stat-icon-img" src={iconMonth} alt="" />
          <span>Miesiąc ({MONTHS[viewMonth]})</span>
          <strong>{fmtHours(monthWorked.hours)}/{fmtHours(monthSum.hours)} h</strong><span className="stat-sub">{monthWorked.clients} spotkań</span>
        </div>
        <div className="card stat stat-violet">
          <img className="stat-icon-img" src={iconMeetings} alt="" />
          <span>Współczynnik (miesiąc)</span>
          <strong className="stat-ratio"><RatioValue value={perHour} emoji /></strong><span className="stat-sub">spotkania / przepracowane godziny</span>
        </div>
      </section>

      <div className="layout">
        <section className="card calendar">
          <div className="calendar-head">
            <button type="button" onClick={() => changeMonth(-1)}>‹</button>
            <h2>{MONTHS[viewMonth]} {viewYear}</h2>
            <button type="button" onClick={() => changeMonth(1)}>›</button>
          </div>
          <div className="weekdays">
            {WEEKDAYS.map((d) => <span key={d}>{d}</span>)}
          </div>
          <div className="days">
            {calendarDays.map((day) => {
              const key = toKey(day)
              const entry = entries[key]
              const classes = [
                'day',
                day.getMonth() !== viewMonth ? 'outside' : '',
                key === toKey(today) ? 'today' : '',
                key === selected ? 'selected' : '',
              ].join(' ')
              return (
                <button
                  type="button" key={key} className={classes}
                  onClick={() => {
                    setSelected(key)
                    setRatioDay((prev) => (prev === key ? null : key))
                  }}
                >
                  <span className="day-number">{day.getDate()}</span>
                  {entry && (entry.hours > 0 || entry.clients > 0) && (
                    <span className="day-data">
                      <span>⏱ <strong>{entry.hours}h</strong></span>
                      <span className="day-meetings">
                        <svg className="meeting-icon" viewBox="0 0 24 24" aria-hidden="true">
                          <circle cx="12" cy="12" r="10" fill="#22c55e" />
                          <path d="M7.5 12.4l3 3 6-6.6" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        <strong>{entry.clients}</strong>
                      </span>
                    </span>
                  )}
                  {ratioDay === key && (
                    <span className="day-ratio">
                      wsp. <RatioValue value={ratioOf(entry)} />
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </section>

        <section className="card editor">
          <h2>
            {selectedDate.toLocaleDateString('pl-PL', {
              weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
            })}
          </h2>
          <label>
            Ilość umówionych spotkań
            <input
              type="number" min="0" step="1" inputMode="numeric"
              value={clients} onChange={(e) => setClients(e.target.value)} placeholder="np. 12"
            />
          </label>
          <label>
            Ilość przepracowanych godzin
            <input
              type="number" min="0" step="0.25" inputMode="decimal"
              value={hours} onChange={(e) => setHours(e.target.value)} placeholder="np. 8"
            />
          </label>
          <div className="actions">
            <button type="button" className="primary" disabled={saving} onClick={() => void saveDay()}>
              {saving ? 'Zapisuję…' : 'Zapisz'}
            </button>
            <button type="button" className="danger" disabled={saving} onClick={() => void deleteDay()}>
              Usuń wpis
            </button>
          </div>
          <p className="hint">
            {employee
              ? `Statystyki osoby: ${employee}${statsLoading ? ' — pobieram z bazy…' : ''}. Zapis trafia do bazy, więc zobaczysz je z dowolnego komputera po wybraniu tego imienia i nazwiska.`
              : 'Wybierz imię i nazwisko w sekcji grafiku poniżej — statystyki zapiszą się w bazie dla tej osoby.'}
          </p>
          {saveMsg && <p className="grafik-ok">{saveMsg}</p>}
        </section>
      </div>


      <GrafikDownload
        token={session.token}
        role={session.role}
        onEmployeeChange={setEmployee}
        lockedEmployee={session.role === 'person' ? (session.employee ?? '') : ''}
        onPersonSession={(s) => {
          localStorage.setItem(AUTH_KEY, JSON.stringify(s))
          onSessionChange(s)
        }}
        onStripChange={setStrip}
        onImport={importToDb}
      />

      <LineChart
        title="Wykres tygodniowy — współczynnik spotkań do godzin"
        labels={currentWeekDays.map((d, i) => `${WEEKDAYS[i]} ${d.getDate()}`)}
        values={currentWeekDays.map((d) => ratioOf(entries[toKey(d)]) ?? 0)}
        highlightIndex={currentWeekDays.findIndex((d) => toKey(d) === toKey(today))}
      />

      <LineChart
        title={`Wykres miesięczny — współczynnik spotkań do godzin, ${MONTHS[viewMonth]} ${viewYear}`}
        labels={monthDays.map((d) => String(d.getDate()))}
        values={monthDays.map((d) => ratioOf(entries[toKey(d)]) ?? 0)}
        highlightIndex={
          viewYear === today.getFullYear() && viewMonth === today.getMonth()
            ? today.getDate() - 1
            : undefined
        }
      />
    </main>
  )
}
