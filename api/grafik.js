// Funkcja serwerowa: loguje się na grafik2.galluppolska.pl danymi
// przysłanymi z aplikacji (zapisanymi tylko w localStorage użytkownika)
// i pobiera stronę grafiku dla projektu NN i wybranego miesiąca.
// Dane logowania NIE są zapisywane w kodzie ani w repozytorium.

const BASE = 'https://grafik2.galluppolska.pl'

const MONTHS = [
  'STYCZEŃ', 'LUTY', 'MARZEC', 'KWIECIEŃ', 'MAJ', 'CZERWIEC',
  'LIPIEC', 'SIERPIEŃ', 'WRZESIEŃ', 'PAŹDZIERNIK', 'LISTOPAD', 'GRUDZIEŃ',
]

function basicAuth(username, password) {
  return 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64')
}

async function fetchPage(url, username, password) {
  const res = await fetch(url, {
    headers: {
      Authorization: basicAuth(username, password),
      'User-Agent':
        'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,*/*',
      'Accept-Language': 'pl-PL,pl;q=0.9',
    },
    redirect: 'follow',
  })
  const buffer = Buffer.from(await res.arrayBuffer())
  return { status: res.status, contentType: res.headers.get('content-type') || '', buffer }
}

// Szuka w HTML linków (href + tekst) i zwraca je jako listę.
function extractLinks(html, baseUrl) {
  const links = []
  const re = /<a\s+[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  let m
  while ((m = re.exec(html)) !== null) {
    const text = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    try {
      links.push({ href: new URL(m[1], baseUrl).toString(), text })
    } catch {
      // pomiń nieprawidłowy adres
    }
  }
  return links
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Tylko POST' })
  }
  const { username, password, month } = req.body || {}
  if (!username || !password) {
    return res.status(400).json({ ok: false, error: 'Brak loginu lub hasła' })
  }
  const monthName = MONTHS[Number(month)]
  if (!monthName) {
    return res.status(400).json({ ok: false, error: 'Nieprawidłowy miesiąc' })
  }

  try {
    // 1. Strona główna z listą projektów i miesięcy
    const home = await fetchPage(BASE + '/', username, password)
    if (home.status !== 200) {
      return res.status(200).json({
        ok: false,
        stage: 'strona główna',
        status: home.status,
        error:
          home.status === 401
            ? 'Serwer odrzucił login lub hasło (401).'
            : `Serwer grafiku zwrócił ${home.status} — prawdopodobnie blokuje połączenia spoza Polski.`,
      })
    }
    const homeHtml = home.buffer.toString('utf-8')
    const links = extractLinks(homeHtml, BASE + '/')

    // 2. Znajdź link miesiąca dla projektu NN:
    //    najpierw linki z tekstem miesiąca, których adres zawiera "nn",
    //    potem wszystkie linki z tekstem miesiąca (wybieramy ostatni —
    //    NN jest jedną z ostatnich tabel na stronie).
    const monthLinks = links.filter(
      (l) => l.text.toUpperCase().includes(monthName),
    )
    const nnLink =
      monthLinks.find((l) => /nn/i.test(l.href)) ||
      monthLinks[monthLinks.length - 1]

    if (!nnLink) {
      return res.status(200).json({
        ok: false,
        stage: 'lista miesięcy',
        error: `Nie znaleziono linku „${monthName}” na stronie grafiku.`,
        availableLinks: links.slice(0, 80),
      })
    }

    // 3. Pobierz stronę/arkusz wybranego miesiąca
    const page = await fetchPage(nnLink.href, username, password)
    if (page.status !== 200) {
      return res.status(200).json({
        ok: false,
        stage: 'arkusz miesiąca',
        status: page.status,
        url: nnLink.href,
        error: `Pobranie arkusza zwróciło ${page.status}.`,
      })
    }

    const isText = /text|html|csv|xml|json/i.test(page.contentType)
    return res.status(200).json({
      ok: true,
      month: monthName,
      url: nnLink.href,
      contentType: page.contentType,
      size: page.buffer.length,
      // Treść zwracamy jako tekst (HTML/CSV) albo base64 (np. XLS)
      encoding: isText ? 'utf-8' : 'base64',
      content: isText
        ? page.buffer.toString('utf-8').slice(0, 2_000_000)
        : page.buffer.toString('base64'),
    })
  } catch (err) {
    return res.status(200).json({
      ok: false,
      stage: 'połączenie',
      error: `Nie udało się połączyć z serwerem grafiku: ${err.message}`,
    })
  }
}
