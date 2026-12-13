import { useEffect, useMemo, useState } from 'react'
import './App.css'
import { decodeGrafikFile, parseGrafik, type GrafikParseResult } from './grafikParser'

type DayEntry = {
  date: string // YYYY-MM-DD
  shiftStart: string
  shiftEnd: string
  hours: number
  clients: number
  note: string
}

const STORAGE_KEY = 'e-konsultant-entries-v1'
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

function loadEntries(): Record<string, DayEntry> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
  } catch {
    return {}
  }
}

function BarChart({
  title,
  labels,
  hours,
  clients,
}: {
  title: string
  labels: string[]
  hours: number[]
  clients: number[]
}) {
  const max = Math.max(1, ...hours, ...clients)
  return (
    <section className="card">
      <h2>{title}</h2>
      <div className="legend">
        <span><i className="dot hours" /> Godziny pracy</span>
        <span><i className="dot clients" /> Umówieni klienci</span>
      </div>
      <div className="chart">
        {labels.map((label, i) => (
          <div className="chart-col" key={`${label}-${i}`}>
            <div className="bars">
              <div
                className="bar hours"
                style={{ height: `${(hours[i] / max) * 100}%` }}
                title={`${label}: ${hours[i]} h`}
              />
              <div
                className="bar clients"
                style={{ height: `${(clients[i] / max) * 100}%` }}
                title={`${label}: ${clients[i]} klientów`}
              />
            </div>
            <span className="chart-label">{label}</span>
          </div>
        ))}
      </div>
    </section>
  )
}


function GrafikDownload({
  onImport,
}: {
  onImport: (entries: DayEntry[]) => void
}) {
  const today = new Date()
  const [uploaded, setUploaded] = useState<{ name: string; content: string } | null>(null)
  const [parsed, setParsed] = useState<GrafikParseResult | null>(null)
  const [employee, setEmployee] = useState('')
  const [nameSearch, setNameSearch] = useState('')
  const [month, setMonth] = useState(today.getMonth())
  const [year, setYear] = useState(today.getFullYear())
  const [imported, setImported] = useState<string | null>(null)

  async function handleUpload(file: File | undefined) {
    if (!file) return
    let content = ''
    try {
      content = decodeGrafikFile(await file.arrayBuffer(), file.name)
    } catch {
      setUploaded({ name: file.name, content: '' })
      setParsed({
        employees: [], dayColumns: 0,
        debug: 'nie udało się odczytać pliku na tym urządzeniu',
      })
      return
    }
    setUploaded({ name: file.name, content })
    setImported(null)
    const result = parseGrafik(content, file.name)
    setParsed(result)
    setEmployee('')
    setNameSearch('')
    if (result.month !== undefined) setMonth(result.month)
    if (result.year !== undefined) setYear(result.year)
  }

  const selected = parsed?.employees.find((e) => e.name === employee)
  const timedShifts = selected?.shifts.filter((s) => s.start && s.end) ?? []

  function importShifts() {
    if (!selected) return
    const entries: DayEntry[] = timedShifts.map((s) => {
      const shiftMonth = s.month ?? month
      const shiftYear = shiftMonth === 11 && month === 0 ? year - 1 : year
      const date = `${shiftYear}-${String(shiftMonth + 1).padStart(2, '0')}-${String(s.day).padStart(2, '0')}`
      const [sh, sm] = s.start!.split(':').map(Number)
      const [eh, em] = s.end!.split(':').map(Number)
      let hours = eh + em / 60 - (sh + sm / 60)
      if (hours < 0) hours += 24
      return {
        date,
        shiftStart: s.start!,
        shiftEnd: s.end!,
        hours: Math.round(hours * 100) / 100,
        clients: 0,
        note: 'Grafik NN',
      }
    })
    onImport(entries)
    setImported(
      `Wgrano ${entries.length} zmian: ${selected.name}, ${MONTHS[month]} ${year}. ` +
        'Zobaczysz je w kalendarzu i w sekcji „Mój grafik”.',
    )
  }

  return (
    <section className="card grafik">
      <h2>⬇ Grafik NN — wgraj arkusz</h2>
      <p className="hint">
        Serwer grafiku blokuje połączenia spoza Polski (403 jeszcze przed sprawdzeniem
        loginu), więc automatyczne pobieranie przez Vercela nie przejdzie. Działa za to
        droga przez Twoją przeglądarkę: otwórz grafik, zaloguj się, kliknij miesiąc
        przy NN, zapisz stronę jako jeden plik (.mht) i wgraj go tutaj — apka sama
        wyciągnie z niego pracowników i ich zmiany. Sam plik .htm (kilkanaście kB)
        to tylko ramka Excela bez tabeli, więc nie zadziała.
      </p>
      <div className="actions">
        <a
          className="primary grafik-open" href="https://grafik2.galluppolska.pl/"
          target="_blank" rel="noreferrer"
        >
          Otwórz stronę grafiku
        </a>
        <label className="grafik-upload">
          Wgraj pobrany arkusz
          <input
            type="file" accept=".html,.htm,.mht,.mhtml,.xls,.xlsx,.csv,.txt,*/*"
            onChange={(e) => handleUpload(e.target.files?.[0])}
          />
        </label>
      </div>
      {uploaded && parsed && parsed.employees.length === 0 && (
        <div className="grafik-ok">
          {/sheet\d+\.htm|_pliki\/|<frameset/i.test(uploaded.content) ? (
            <p>
              ⚠️ Wgrano: {uploaded.name} ({Math.round(uploaded.content.length / 1024)} kB)
              — to sama ramka Excela, tabela grafiku jest w osobnym pliku
              (folder „_pliki”, plik sheet001.htm), więc podgląd jest pusty.
              Wgraj zamiast tego stronę zapisaną jako jeden plik .mht
              (w przeglądarce: Zapisz stronę jako → jeden plik) albo sam
              plik sheet001.htm z folderu „_pliki”.
            </p>
          ) : (
            <p>
              ✓ Wgrano: {uploaded.name} ({Math.round(uploaded.content.length / 1024)} kB),
              ale nie udało się automatycznie rozpoznać tabeli pracowników
              {parsed.debug ? ` (${parsed.debug})` : ''}. Wyślij ten plik do Puszka,
              a dopasuje wyciąganie do jego formatu.
            </p>
          )}
        </div>
      )}
      {parsed && parsed.employees.length > 0 && (
        <div className="grafik-extract">
          <p className="grafik-ok">
            ✓ Rozpoznano {parsed.employees.length} pracowników
            {parsed.dayColumns ? ` i ${parsed.dayColumns} dni` : ''} z pliku {uploaded?.name}.
          </p>
          <p className="hint">Wybierz, czyj plan chcesz zobaczyć:</p>
          <div className="grafik-creds">
            <label>
              Szukaj nazwiska
              <input
                type="search" value={nameSearch}
                onChange={(e) => setNameSearch(e.target.value)}
                placeholder="np. Kowalski"
              />
            </label>
            <label>
              Pracownik
              <select value={employee} onChange={(e) => setEmployee(e.target.value)}>
                <option value="">— wybierz pracownika —</option>
                {parsed.employees
                  .filter((e) =>
                    e.name.toLowerCase().includes(nameSearch.trim().toLowerCase()),
                  )
                  .map((e) => (
                    <option key={e.name} value={e.name}>
                      {e.name} ({e.shifts.length} wpisów)
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Miesiąc
              <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
                {MONTHS.map((name, i) => (
                  <option key={name} value={i}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              Rok
              <input
                type="number" value={year}
                onChange={(e) => setYear(Number(e.target.value) || today.getFullYear())}
              />
            </label>
          </div>
          {selected && (
            <ul className="schedule">
              {selected.shifts.map((s) => (
                <li key={`${s.month ?? month}-${s.day}`}>
                  <strong>{s.day} {MONTHS[s.month ?? month]}</strong>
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
              type="button" className="primary" onClick={importShifts}
              disabled={!timedShifts.length}
            >
              Wgraj zmiany do kalendarza ({timedShifts.length})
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
        </div>
      )}
    </section>
  )
}

export default function App() {
  const today = useMemo(() => new Date(), [])
  const [entries, setEntries] = useState<Record<string, DayEntry>>(loadEntries)
  const [viewYear, setViewYear] = useState(today.getFullYear())
  const [viewMonth, setViewMonth] = useState(today.getMonth())
  const [selected, setSelected] = useState<string>(toKey(today))

  const [shiftStart, setShiftStart] = useState('')
  const [shiftEnd, setShiftEnd] = useState('')
  const [hours, setHours] = useState('')
  const [clients, setClients] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
  }, [entries])

  useEffect(() => {
    const entry = entries[selected]
    setShiftStart(entry?.shiftStart ?? '')
    setShiftEnd(entry?.shiftEnd ?? '')
    setHours(entry ? String(entry.hours || '') : '')
    setClients(entry ? String(entry.clients || '') : '')
    setNote(entry?.note ?? '')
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
  const perHour = monthSum.hours > 0 ? (monthSum.clients / monthSum.hours).toFixed(2) : '0'

  const upcoming = useMemo(() => {
    const todayKey = toKey(today)
    return Object.values(entries)
      .filter((e) => e.date >= todayKey && (e.shiftStart || e.shiftEnd))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 14)
  }, [entries, today])

  function changeMonth(delta: number) {
    const next = new Date(viewYear, viewMonth + delta, 1)
    setViewYear(next.getFullYear())
    setViewMonth(next.getMonth())
  }

  function saveDay() {
    const entry: DayEntry = {
      date: selected,
      shiftStart,
      shiftEnd,
      hours: Number(hours) || 0,
      clients: Number(clients) || 0,
      note: note.trim(),
    }
    setEntries((prev) => ({ ...prev, [selected]: entry }))
  }

  function deleteDay() {
    setEntries((prev) => {
      const copy = { ...prev }
      delete copy[selected]
      return copy
    })
  }

  const selectedDate = parseKey(selected)

  return (
    <main className="app">
      <header className="header">
        <div className="logo-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5Zm0 0a9 9 0 0 1 18 0m0 0v5a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3Z"/><path d="M21 16v2a4 4 0 0 1-4 4h-5"/></svg>
        </div>
        <div>
          <h1>E-Konsultant</h1>
          <p>Grafik pracy, godziny i umówieni klienci — wszystko w jednym miejscu.</p>
        </div>
      </header>

      <section className="summary">
        <div className="card stat stat-blue">
          <span className="stat-icon">◷</span>
          <span>Tydzień</span>
          <strong>{weekSum.hours} h · {weekSum.clients} klientów</strong>
        </div>
        <div className="card stat stat-green">
          <span className="stat-icon">▦</span>
          <span>Miesiąc ({MONTHS[viewMonth]})</span>
          <strong>{monthSum.hours} h · {monthSum.clients} klientów</strong>
        </div>
        <div className="card stat stat-violet">
          <span className="stat-icon">↗</span>
          <span>Klienci / godzina (miesiąc)</span>
          <strong>{perHour}</strong>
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
                <button type="button" key={key} className={classes} onClick={() => setSelected(key)}>
                  <span className="day-number">{day.getDate()}</span>
                  {entry?.shiftStart && (
                    <span className="day-shift">{entry.shiftStart}–{entry.shiftEnd || '?'}</span>
                  )}
                  {entry && (entry.hours > 0 || entry.clients > 0) && (
                    <span className="day-data">{entry.hours} h · {entry.clients} kl.</span>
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
            Zmiana od
            <input type="time" value={shiftStart} onChange={(e) => setShiftStart(e.target.value)} />
          </label>
          <label>
            Zmiana do
            <input type="time" value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} />
          </label>
          <label>
            Ile godzin robiłem/am
            <input
              type="number" min="0" step="0.25" inputMode="decimal"
              value={hours} onChange={(e) => setHours(e.target.value)} placeholder="np. 8"
            />
          </label>
          <label>
            Ilu klientów umówiłem/am
            <input
              type="number" min="0" step="1" inputMode="numeric"
              value={clients} onChange={(e) => setClients(e.target.value)} placeholder="np. 12"
            />
          </label>
          <label>
            Notatka
            <input
              type="text" value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="opcjonalnie"
            />
          </label>
          <div className="actions">
            <button type="button" className="primary" onClick={saveDay}>Zapisz dzień</button>
            <button type="button" className="danger" onClick={deleteDay}>Usuń wpis</button>
          </div>
          <p className="hint">Dane zapisują się lokalnie w tej przeglądarce.</p>
        </section>
      </div>

      <section className="card">
        <h2>Mój grafik — najbliższe zmiany</h2>
        {upcoming.length === 0 ? (
          <p className="hint">
            Brak wpisanych zmian. Kliknij dzień w kalendarzu i wpisz godziny zmiany
            (np. 8:00–16:00), a pojawi się tutaj.
          </p>
        ) : (
          <ul className="schedule">
            {upcoming.map((e) => (
              <li key={e.date}>
                <strong>
                  {parseKey(e.date).toLocaleDateString('pl-PL', {
                    weekday: 'short', day: 'numeric', month: 'short',
                  })}
                </strong>
                <span>{e.shiftStart}–{e.shiftEnd || '?'}</span>
                {e.note && <span className="hint">{e.note}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <GrafikDownload
        onImport={(imported) =>
          setEntries((prev) => {
            const next = { ...prev }
            for (const entry of imported) {
              const existing = next[entry.date]
              next[entry.date] = existing
                ? { ...entry, clients: existing.clients, note: existing.note || entry.note, hours: existing.hours || entry.hours }
                : entry
            }
            return next
          })
        }
      />

      <BarChart
        title="Wykres tygodniowy"
        labels={weekDays.map((d, i) => `${WEEKDAYS[i]} ${d.getDate()}`)}
        hours={weekDays.map((d) => entries[toKey(d)]?.hours || 0)}
        clients={weekDays.map((d) => entries[toKey(d)]?.clients || 0)}
      />

      <BarChart
        title={`Wykres miesięczny — ${MONTHS[viewMonth]} ${viewYear}`}
        labels={monthDays.map((d) => String(d.getDate()))}
        hours={monthDays.map((d) => entries[toKey(d)]?.hours || 0)}
        clients={monthDays.map((d) => entries[toKey(d)]?.clients || 0)}
      />
    </main>
  )
}
