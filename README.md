# E-Konsultant

Aplikacja dla pracowników infolinii: grafik pracy, kalendarz z wpisami
„ile godzin robiłem/am danego dnia i ilu klientów umówiłem/am” oraz
wykresy tygodniowe i miesięczne.

## Funkcje

- Kalendarz miesięczny z podglądem zmian, godzin i klientów na każdy dzień
- Wpisywanie na dzień: zmiana od–do, godziny pracy, umówieni klienci, notatka
- Lista najbliższych zmian (grafik)
- Podsumowanie tygodnia i miesiąca + klienci na godzinę
- Wykres tygodniowy i miesięczny (godziny vs klienci)
- Dane zapisywane lokalnie w przeglądarce (localStorage)

## Uruchomienie lokalnie

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

Projekt jest przygotowany pod Vercel (`vercel.json`: framework Vite,
build `npm run build`, output `dist`) — po podpięciu repozytorium
każdy commit na główną gałąź sam wywołuje build i wdrożenie.
