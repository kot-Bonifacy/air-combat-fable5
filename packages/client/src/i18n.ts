// Lokalizacja interfejsu (PL/EN) — WYŁĄCZNIE po stronie klienta (zakres „widoczności gracza").
// Domyślny język to polski; gracz przełącza na angielski w pierwszym oknie (wybór nicku). Wybór
// zapisujemy w localStorage (jak nick) — bez wpływu na protokół czy serwer.
//
// Zasady zakresu (decyzje usera 2026-07-22):
//  • tłumaczymy WSZYSTKO widoczne dla gracza: pierwsze okno, poczekalnię, HUD, tabelę wyników,
//    killfeed, komunikaty śmierci, menu pauzy, pasek strefy, ekrany ładowania/błędów;
//  • tłumaczymy ETYKIETY, ale nazwy własne ZOSTAJĄ (Spitfire/Bf 109/Zero, nicki graczy, kalibry
//    broni, nazwy wariantów). Poziomy trudności i etykiety wartości tłumaczymy („trudny"→„hard").
//
// Poza zakresem (świadomie): panele diagnostyczne DEV (net-debug-overlay, net-conditions-panel) —
// to narzędzia techniczne, nie elementy rozgrywki.
//
// Retranslacja w locie: moduły z tekstami ustawianymi RAZ (w konstruktorze) rejestrują się przez
// `onLangChange` i odświeżają etykiety, gdy gracz przełączy język. Elementy rysowane co klatkę
// (HUD, pasek strefy, killfeed, tabela na żywo) po prostu wołają `t()` przy każdym renderze.

export type Lang = 'pl' | 'en';

const LANG_STORAGE_KEY = 'air-combat:lang';
const DEFAULT_LANG: Lang = 'pl';

/** Wartości interpolacji: `{klucz}` w tekście podmieniamy na wartość z tego obiektu. */
export type MsgParams = Record<string, string | number>;

// === SŁOWNIK POLSKI (źródło kluczy) ===
// Klucze wywodzimy z tego obiektu (`keyof typeof pl`), a słownik EN MUSI mieć te same klucze —
// brak klucza w EN = błąd kompilacji (Record<MessageKey, string>). Zachowane wiodące spacje w
// ostrzeżeniach HUD są istotne (doklejane do wiersza monospace).
const pl = {
  // --- menu główne i ekrany (docs/menu-v2.md, M6) ---
  'menu.pressKey': 'Naciśnij dowolny klawisz',
  'menu.solo': 'Walka z botami',
  'menu.multiplayer': 'Gra wieloosobowa',
  'menu.planes': 'Samoloty',
  'menu.settings': 'Ustawienia',
  'menu.controls': 'Sterowanie',
  'menu.credits': 'Autorzy',
  'menu.quit': 'Wyjdź z gry',
  'menu.previous': 'Poprzednia wartość',
  'menu.next': 'Następna wartość',
  'menu.hint.select': 'Wybierz',
  'menu.hint.change': 'Zmień',
  'menu.hint.confirm': 'Zatwierdź',
  'menu.hint.open': 'Otwórz stronę',
  'menu.hint.send': 'Wyślij',
  'menu.hint.back': 'Wróć',
  'menu.connecting': 'Łączenie z serwerem',
  'menu.connected': 'Połączono',
  'menu.ping': 'Ping {ms} ms',
  'menu.offline': 'Brak połączenia z serwerem',

  'planes.speed': 'Prędkość na 3000 m',
  'planes.speed.value': '{n} km/h',
  'planes.turn': 'Pełny zakręt',
  'planes.turn.value': '{n} s',
  'planes.climb': 'Wznoszenie',
  'planes.climb.value': '{n} m/s',
  'planes.toughness': 'Wytrzymałość',
  'planes.toughness.value': '{n} pkt',
  'planes.weapons': 'Uzbrojenie',
  'planes.spitfire':
    'Wszechstronny i najbardziej wytrzymały. Dobrze skręca, szybko się wznosi i słucha sterów także przy dużej prędkości.',
  'planes.bf109':
    'Najszybszy z trójki, z działkami 20 mm w skrzydłach. Atakuj z góry i odchodź nurkowaniem, bo w zakręcie przegrywa z każdym.',
  'planes.zero':
    'Skręca najciaśniej, ale jest kruchy i łatwo się zapala. Powyżej 370 km/h lotki sztywnieją, więc walcz przy małej prędkości.',

  'settings.nick': 'Pseudonim',
  'settings.fullscreen': 'Pełny ekran',
  'settings.quality': 'Jakość grafiki',
  'settings.volume': 'Głośność',
  'settings.arrows': 'Strzałki do samolotów poza kadrem',
  'settings.on': 'tak',
  'settings.off': 'nie',
  'settings.muted': 'wyciszona',

  'credits.model.spitfire': 'Model Spitfire’a',
  'credits.model.bf109': 'Model Bf 109',
  'credits.model.zero': 'Model Zero',
  'credits.engine.spitfire': 'Silnik Spitfire’a',
  'credits.engine.bf109': 'Silnik Bf 109',
  'credits.engine.zero': 'Silnik Zero',
  'credits.explosion': 'Wybuch',
  'credits.horizon': 'Sztuczny horyzont',
  'credits.font': 'Krój pisma',
  'credits.changed': 'Modele, dźwięki i sztuczny horyzont zostały przerobione na potrzeby gry.',
  'credits.others':
    'Korzystamy też z three.js (MIT), Draco (Apache 2.0) oraz materiałów CC0: Poly Haven, EricsSoundschmiede, qubodup i coolguy244e.',

  // --- walka z botami, lista pokoi, poczekalnia (M7) ---
  'field.plane': 'Twój samolot',
  'field.mode': 'Tryb',
  'field.start': 'Start',
  'mode.ffa': 'każdy na każdego',
  'mode.team': 'drużynowy',
  'solo.enemies': 'Przeciwnicy',
  'solo.allies': 'Sojusznicy',
  'solo.level': 'Poziom botów',
  'solo.botPlanes': 'Samoloty botów',
  'solo.randomPlanes': 'losowe',
  'rooms.code': 'Kod',
  'rooms.players': 'Gracze',
  'rooms.count': '{count} z {max}',
  'rooms.empty': 'Nikt teraz nie czeka w poczekalni. Załóż pokój albo wpisz kod od znajomego.',
  'rooms.more': 'Dalszych pokoi: {n}. Wejdziesz do nich po kodzie.',
  'rooms.create': 'Załóż pokój',
  'rooms.code.label': 'Kod od znajomego',
  'rooms.code.short': 'Kod pokoju ma {n} znaki.',
  'rooms.join': 'Dołącz',
  'room.title': 'Pokój {code}',
  'room.share': 'Podaj ten kod znajomym. Wpiszą go w „Grze wieloosobowej”.',
  'room.team': 'Twoja drużyna',
  'room.botPlane': 'Samolot nowego bota',
  'room.randomPlane': 'losowy',
  'room.botLevel': 'Poziom nowego bota',
  'room.pilots': 'Piloci: {count} z {max}',
  'room.teamHead': '{team}: {count}',
  'room.addBot': 'Dodaj bota',
  'room.full': 'Pokój pełny',
  'room.you': '{nick} (Ty)',
  'room.state.host': 'gospodarz',
  'room.state.ready': 'gotów',
  'room.state.notReady': 'niegotów',
  'room.state.away': 'rozłączony',
  'room.state.bot': 'bot, {level}',
  'room.state.botOnly': 'bot',
  'room.move': 'Zmień drużynę',
  'room.remove': 'Usuń bota',
  'room.ready': 'Gotów',
  'room.unready': 'Cofnij gotowość',
  'room.leave': 'Opuść pokój',
  'room.note.ready': 'Gotowi: {ready} z {total}',
  'room.note.emptyTeam': 'W każdej drużynie musi być pilot albo bot.',
  'room.note.guest': 'Mecz zaczyna gospodarz.',
  'room.note.inProgress': 'Trwa mecz. Dołączysz, gdy gospodarz zacznie następny.',
  'room.chat': 'Czat',
  'room.chatPlaceholder': 'Napisz wiadomość',

  'lang.label': 'Język',

  'quality.low': 'niska',
  'quality.medium': 'średnia',
  'quality.high': 'wysoka',

  // --- drużyny ---
  'team.a': 'Drużyna A',
  'team.b': 'Drużyna B',
  'team.n': 'Drużyna {n}',
  'team.own': 'Twoja drużyna',
  'team.enemies': 'Wrogowie',

  // --- poziomy trudności botów ---
  'diff.latwy': 'łatwy',
  'diff.normalny': 'normalny',
  'diff.trudny': 'trudny',
  'diff.as': 'as',

  // --- menu: ekran „Sterowanie” ---
  'help.goal': 'Cel: utrzymaj STREFĘ nad górą przez {min} min albo wybij wrogów. Uważaj na ziemię i przeciągnięcie przy ostrym zakręcie. Na lotnisku po {s} s postoju odzyskasz amunicję, paliwo i sprawny samolot.',
  'help.act.aim': 'Lot i celowanie',
  'help.act.fire': 'Ogień',
  'help.act.zoom': 'Przybliżenie',
  'help.act.pause': 'Menu pauzy',
  'help.act.mute': 'Wyciszenie dźwięku',
  'help.act.pitch': 'Nos w górę / w dół',
  'help.act.roll': 'Przechylenie w lewo / prawo',
  'help.act.yaw': 'Ster kierunku w lewo / prawo',
  'help.act.throttle': 'Gaz więcej / mniej',
  'help.act.wep': 'WEP (moc awaryjna)',
  'help.act.flaps': 'Klapy',
  'help.act.gear': 'Podwozie',
  'help.act.look': 'Rozglądanie się',
  'help.act.scoreboard': 'Tabela wyników',
  'help.act.netpanel': 'Panel sieci',
  'help.key.aim': 'Mysz (najpierw kliknij w ekran)',
  'help.key.fire': 'Lewy przycisk myszy lub Spacja',
  'help.key.zoom': 'Prawy przycisk myszy (przytrzymaj)',
  'help.key.pause': 'Esc',
  'help.key.mute': 'M',
  'help.key.pitch': 'S / W lub strzałki',
  'help.key.roll': 'A / D lub strzałki',
  'help.key.yaw': 'Q / E',
  'help.key.throttle': 'Lewy Shift / lewy Ctrl',
  'help.key.wep': 'Lewy Shift przy pełnym gazie',
  'help.key.flaps': 'F (kolejne pozycje)',
  'help.key.gear': 'G (przed lądowaniem)',
  'help.key.look': 'Lewy Alt (przytrzymaj)',
  'help.key.scoreboard': 'Tab (przytrzymaj)',
  'help.key.netpanel': 'N',

  // --- błędy lobby (klient mapuje kod z serwera) ---
  'error.version': 'Niezgodna wersja gry — odśwież stronę.',
  'error.notHost': 'Może to zrobić tylko gospodarz pokoju.',
  'error.badCode': 'Nieprawidłowy lub nieistniejący kod pokoju.',
  'error.full': 'Pokój jest pełny.',

  // --- HUD: etykiety wierszy ---
  'hud.alt': 'alt',
  'hud.climb': 'wznosz.',
  'hud.throttle': 'gaz',
  'hud.temp': 'temp.',
  'hud.fuel': 'paliwo',
  'hud.ctrl': 'ster',
  'hud.ammo': 'amun.',
  'hud.flaps': 'klapy',
  'hud.mouse': 'mysz',
  'hud.keyboard': 'klawiatura',
  'hud.noWep': 'bez WEP',
  'hud.flaps.torn': 'URWANE',
  'hud.gear': 'podwozie',
  'hud.gear.down': 'WYSUNIĘTE',
  'hud.gear.extending': 'wysuwa się',
  'hud.gear.retracting': 'chowa się',
  'hud.gear.tooFast': 'za szybko — zwolnij poniżej {kmh} km/h',
  'hud.gear.upAfterTakeoff': 'schowa się po starcie',
  'hud.service': 'obsługa',
  // lotnisko: znacznik, podpowiedzi na środku ekranu i przyczyna nieudanego lądowania (landing-guide.ts)
  'number.decimal': ',',
  'airfield.name': 'lotnisko',
  'airfield.ammo': 'amunicja',
  'airfield.fuel': 'paliwo',
  'airfield.repair': 'naprawa',
  'landing.hint.gear': 'WYSUŃ PODWOZIE (G)',
  'landing.hint.gearNotDown': 'PODWOZIE NIE WYSZŁO — DODAJ GAZU',
  'landing.hint.sink': 'ZA DUŻE OPADANIE — NOS W GÓRĘ',
  'landing.hint.noseHigh': 'NOS ZA WYSOKO',
  'landing.hint.noseLow': 'NOS ZA NISKO',
  'landing.hint.bank': 'WYRÓWNAJ SKRZYDŁA',
  'landing.hint.drift': 'LECISZ BOKIEM — WYPROSTUJ NOS',
  'landing.hint.align': 'PODEJDŹ WZDŁUŻ PASA',
  'landing.hint.tooFast': 'ZA SZYBKO — ZDEJMIJ GAZ, WYSUŃ KLAPY (F)',
  'landing.hint.tooFar': 'ZA MAŁO PASA — DODAJ GAZU I PODEJDŹ JESZCZE RAZ',
  'landing.hint.pullUp': 'NOS W GÓRĘ — CELOWNIK WYŻEJ ALBO S',
  'landing.hint.taxi': 'PODJEDŹ NA PAS — TAM JEST OBSŁUGA',
  'landing.hint.stop': 'ZATRZYMAJ SIĘ — GAZ NA ZERO',
  'landing.hint.fire': 'POŻAR — OBSŁUGA RUSZY, GDY ZGAŚNIE',
  'landing.hint.ready': 'GOTOWY DO STARTU — PEŁNY GAZ',
  'landing.crash.gearUp': 'PODWOZIE SCHOWANE',
  'landing.crash.gearMoving': 'PODWOZIE NIE WYSZŁO DO KOŃCA',
  'landing.crash.area': 'POZA LOTNISKIEM',
  'landing.crash.leftField': 'WYJAZD POZA LOTNISKO',
  'landing.crash.sink': 'ZA DUŻE OPADANIE: {ms} m/s, LIMIT {max}',
  'landing.crash.noseHigh': 'NOS ZA WYSOKO',
  'landing.crash.noseLow': 'NOS ZA NISKO',
  'landing.crash.bank': 'ZA DUŻY PRZECHYŁ',
  'landing.crash.drift': 'LĄDOWANIE BOKIEM',

  // --- HUD: nazwy pozycji klap (z JSON samolotów) ---
  'flaps.schowane': 'schowane',
  'flaps.bojowe': 'bojowe',
  'flaps.pełne': 'pełne',

  // --- HUD: sufiksy ostrzeżeń (wiodące spacje istotne) ---
  'hud.warn.aileronsLocked': '   *** LOTKI ZABETONOWANE ***',
  'hud.warn.aileronsStiff': '   ! lotki sztywne — zwolnij !',
  'hud.warn.vneTear': '   *** Vne — WYRWIE SKRZYDŁA ***',
  'hud.warn.vne': '   ! Vne — zwolnij !',
  'hud.warn.ammoEmpty': '   *** PUSTE ***',
  'hud.warn.low': '   ! mało !',
  'hud.warn.fuelEmpty': '   *** SILNIK STANĄŁ ***',
  'hud.warn.engineCut': '   *** PRZERYWA ***',
  'hud.warn.overheat': '   *** PRZEGRZANIE ***',
  'hud.lowFps': 'KARTA GRAFICZNA ZA SŁABA',

  // --- HUD: duże ostrzeżenia (środek ekranu) ---
  'hud.big.stall': 'PRZECIĄGNIĘCIE',
  'hud.big.buffet': 'BUFFET',
  'hud.big.vne': 'PRZEKROCZONA Vne — DRŻENIE URYWA SKRZYDŁA',
  'hud.big.greyout': 'SZARZENIE — ODPUŚĆ G',
  'hud.big.redout': 'CZERWIENIENIE OBRAZU — PRZESTAŃ PCHAĆ',
  'hud.big.engineCut': 'SILNIK PRZERYWA — UJEMNE G',
  'hud.big.overheat': 'PRZEGRZANIE SILNIKA — ZMNIEJSZ GAZ',
  'hud.big.noFuel': 'BRAK PALIWA — SILNIK STANĄŁ',

  // --- tabela wyników ---
  'sb.title': 'Wyniki',
  'sb.col.pilot': 'Pilot',
  'sb.col.kills': 'Z',
  'sb.col.deaths': 'Ś',
  'sb.col.assists': 'A',
  'sb.col.plane': 'Samolot',
  'sb.col.info': 'Info',
  'sb.col.zone': 'Strefa',
  'sb.col.pts': 'Pkt',
  'sb.col.ping': 'Ping',
  'results.draw': 'Remis',
  'results.enemiesWin': 'Wygrywają wrogowie',
  'results.reason.zone': 'Przejęta strefa',
  'results.reason.enemiesOut': 'Wrogowie wyeliminowani',
  'results.reason.teamOut': 'Twoja drużyna wyeliminowana',
  'results.reason.bothTeams': 'Obie drużyny wyeliminowane',
  'results.reason.lastStanding': 'Ostatni ocalały',
  'results.reason.nobody': 'Nikt nie ocalał',
  'results.hideTable': 'Pokaż lub ukryj tabelę',
  'results.win': 'Zwycięstwo',
  'results.playerWin': 'Wygrywa {nick}',
  'results.backToLobby': 'Wróć do poczekalni',
  'results.backToSolo': 'Wróć do walki z botami',
  'results.mainMenu': 'Menu główne',

  // --- nakładka po zestrzeleniu ---
  'downed.hint': 'Steruj wrakiem: W/S/A/D i Q/E. Ogień: Spacja.',
  'downed.hintSpinning': 'Bez skrzydła stery nie działają. Ogień: Spacja.',
  'downed.spectate': 'Obserwuj walkę',
  'downed.scoreboard': 'Tabela wyników',
  'downed.end': 'Zakończ misję',

  // --- menu pauzy ---
  'pause.title': 'Pauza',
  'pause.resume': 'Wróć do gry',
  'pause.end': 'Zakończ misję',
  'pause.backToLobby': 'Wróć do poczekalni',
  'pause.hintHumans': 'Po wyjściu mecz potrwa dalej bez ciebie. Dołączysz do następnego.',
  'pause.hintSolo': 'Po wyjściu walka się skończy i wrócisz do jej ustawień.',
  'pause.hintBots': 'Po wyjściu mecz się skończy i wrócisz do poczekalni.',

  // --- pasek strefy ---
  'zone.own': 'PRZEJMUJESZ STREFĘ',
  'zone.enemy': 'WRÓG PRZEJMUJE STREFĘ',
  'zone.contested': 'STREFA SPORNA — pauza',
  'zone.neutral': 'STREFA WOLNA — leć nad górę',
  'zone.enemyLabel': '◀ WRÓG',
  'zone.youLabel': 'TY ▶',
  'zone.target': 'cel {clock}',

  // --- HUD uszkodzeń: strefy + flagi ---
  'zone.engine': 'SILNIK',
  'zone.cockpit': 'PILOT',
  'zone.tank': 'ZBIORNIK',
  'zone.wing': 'SKRZYDŁO',
  'zone.tail': 'OGON',
  'zone.fire': 'POŻAR',
  'dmg.fire': '🔥 POŻAR',
  'dmg.leak': '⛽ WYCIEK',
  'dmg.pilot': '✚ PILOT',
  'dmg.integrity': 'integr. {pct}%',

  // --- killfeed / komunikaty śmierci ---
  'death.shotDown': 'ZESTRZELONY',
  'death.collision': 'KOLIZJA',
  'death.crashed': 'ROZBITY',
  'death.engineFire': 'POŻAR SILNIKA',
  'death.structural': 'ROZPAD KONSTRUKCJI',
  'death.withModule': '{base} — {module}',
  'feed.teammate': ' (sojusznik!)',
  'feed.kill': '✕ {killer} → {victim}{teamkill}',
  'feed.death': '✕ {victim} — {reason}',
  'feed.reason.collision': 'kolizja',
  'feed.reason.flak': 'ostrzał z ziemi',
  'feed.reason.overheat': 'pożar silnika',
  'feed.reason.structure': 'rozpad konstrukcji',
  'feed.reason.crash': 'rozbicie',

  // --- tabela: kolumna „Info" (wartości) ---
  'info.botLevel': 'poziom: {level}',
  'info.botLevelUnknown': 'poziom: —',
  'info.arrows': 'strzałki: {state}',
  'info.on': 'wł.',
  'info.off': 'wył.',

  // --- alerty pełnoekranowe ---
  'alert.spectating': 'OBSERWUJESZ',
  'alert.spectatingWho': 'OBSERWUJESZ: {name}',
  'alert.spectateSwitch': '{who}   [LPM] zmień samolot',
  'alert.arenaEdge': 'KONIEC MAPY ZA {m} m — NASTĄPI PRZENIESIENIE',

  // --- ekran ładowania ---
  'loading.connecting': 'Łączenie z serwerem',
  'loading.world': 'Wczytywanie',
  'loading.models': 'Wczytywanie samolotów: {ready} z {total}',

  // --- nakładka połączenia ---
  'conn.reconnecting': 'Wznawianie połączenia',
  'conn.reconnectingMsg': 'Zaraz wrócisz do swojego samolotu. Próbujemy jeszcze {s} s.',
  'conn.errorHead': 'Błąd połączenia',
  'conn.tryAgain': 'Spróbuj ponownie',
  'conn.closedHead': 'Rozłączono',
  'conn.reconnect': 'Połącz ponownie',
  'conn.msg.error': 'Nie udało się połączyć z serwerem gry.',
  'conn.msg.shutdown': 'Serwer gry jest właśnie uruchamiany ponownie. Spróbuj za chwilę.',
  'conn.msg.closed': 'Połączenie z serwerem zostało przerwane.',

  // --- błąd WebGL (index.html) ---
  'webgl.head': 'Grafika 3D niedostępna',
  'webgl.body': 'Przeglądarka utraciła kontekst WebGL albo go nie obsługuje. Sprawdź, czy włączona jest akceleracja sprzętowa, i odśwież stronę.',
  'webgl.refresh': 'Odśwież',

} as const;

export type MessageKey = keyof typeof pl;

// === SŁOWNIK ANGIELSKI ===
// Nazwy własne (Spitfire/Bf 109/Zero, kalibry, warianty) i nicki NIE są tu tłumaczone — zostają
// z shared / danych gracza. Skróty klawiszy dopasowane do konwencji anglojęzycznych (LMB/RMB).
const en: Record<MessageKey, string> = {
  'menu.pressKey': 'Press any key',
  'menu.solo': 'Fight bots',
  'menu.multiplayer': 'Multiplayer',
  'menu.planes': 'Aircraft',
  'menu.settings': 'Settings',
  'menu.controls': 'Controls',
  'menu.credits': 'Credits',
  'menu.quit': 'Quit game',
  'menu.previous': 'Previous value',
  'menu.next': 'Next value',
  'menu.hint.select': 'Select',
  'menu.hint.change': 'Change',
  'menu.hint.confirm': 'Confirm',
  'menu.hint.open': 'Open page',
  'menu.hint.send': 'Send',
  'menu.hint.back': 'Back',
  'menu.connecting': 'Connecting to server',
  'menu.connected': 'Connected',
  'menu.ping': 'Ping {ms} ms',
  'menu.offline': 'No connection to server',

  'planes.speed': 'Speed at 3000 m',
  'planes.speed.value': '{n} km/h',
  'planes.turn': 'Full turn',
  'planes.turn.value': '{n} s',
  'planes.climb': 'Climb rate',
  'planes.climb.value': '{n} m/s',
  'planes.toughness': 'Toughness',
  'planes.toughness.value': '{n} pts',
  'planes.weapons': 'Armament',
  'planes.spitfire':
    'An all-rounder, and the toughest of the three. It turns well, climbs fast and still answers the controls at high speed.',
  'planes.bf109':
    'The fastest of the three, with 20 mm cannons in the wings. Attack from above and dive away, because every opponent out-turns it.',
  'planes.zero':
    'Turns tighter than anything else, but it is fragile and catches fire easily. Its ailerons stiffen above 370 km/h, so keep the fight slow.',

  'settings.nick': 'Callsign',
  'settings.fullscreen': 'Full screen',
  'settings.quality': 'Graphics quality',
  'settings.volume': 'Volume',
  'settings.arrows': 'Arrows to off-screen aircraft',
  'settings.on': 'on',
  'settings.off': 'off',
  'settings.muted': 'muted',

  'credits.model.spitfire': 'Spitfire model',
  'credits.model.bf109': 'Bf 109 model',
  'credits.model.zero': 'Zero model',
  'credits.engine.spitfire': 'Spitfire engine',
  'credits.engine.bf109': 'Bf 109 engine',
  'credits.engine.zero': 'Zero engine',
  'credits.explosion': 'Explosion',
  'credits.horizon': 'Artificial horizon',
  'credits.font': 'Typeface',
  'credits.changed': 'The models, sounds and artificial horizon were modified for this game.',
  'credits.others':
    'Also used: three.js (MIT), Draco (Apache 2.0) and CC0 material by Poly Haven, EricsSoundschmiede, qubodup and coolguy244e.',

  'field.plane': 'Your aircraft',
  'field.mode': 'Mode',
  'field.start': 'Start',
  'mode.ffa': 'free-for-all',
  'mode.team': 'teams',
  'solo.enemies': 'Enemies',
  'solo.allies': 'Allies',
  'solo.level': 'Bot level',
  'solo.botPlanes': 'Bot aircraft',
  'solo.randomPlanes': 'random',
  'rooms.code': 'Code',
  'rooms.players': 'Players',
  'rooms.count': '{count} of {max}',
  'rooms.empty': 'Nobody is waiting for players right now. Create a room or enter a code from a friend.',
  'rooms.more': 'More rooms: {n}. Use a code to join them.',
  'rooms.create': 'Create room',
  'rooms.code.label': 'Code from a friend',
  'rooms.code.short': 'A room code has {n} characters.',
  'rooms.join': 'Join',
  'room.title': 'Room {code}',
  'room.share': 'Give this code to your friends. They enter it under “Multiplayer”.',
  'room.team': 'Your team',
  'room.botPlane': 'New bot’s aircraft',
  'room.randomPlane': 'random',
  'room.botLevel': 'New bot’s level',
  'room.pilots': 'Pilots: {count} of {max}',
  'room.teamHead': '{team}: {count}',
  'room.addBot': 'Add bot',
  'room.full': 'Room full',
  'room.you': '{nick} (you)',
  'room.state.host': 'host',
  'room.state.ready': 'ready',
  'room.state.notReady': 'not ready',
  'room.state.away': 'disconnected',
  'room.state.bot': 'bot, {level}',
  'room.state.botOnly': 'bot',
  'room.move': 'Switch team',
  'room.remove': 'Remove bot',
  'room.ready': 'Ready',
  'room.unready': 'Not ready',
  'room.leave': 'Leave room',
  'room.note.ready': 'Ready: {ready} of {total}',
  'room.note.emptyTeam': 'Each team needs at least one pilot or bot.',
  'room.note.guest': 'The host starts the match.',
  'room.note.inProgress': 'A match is on. You will join when the host starts the next one.',
  'room.chat': 'Chat',
  'room.chatPlaceholder': 'Type a message',

  'lang.label': 'Language',

  'quality.low': 'low',
  'quality.medium': 'medium',
  'quality.high': 'high',

  'team.a': 'Team A',
  'team.b': 'Team B',
  'team.n': 'Team {n}',
  'team.own': 'Your team',
  'team.enemies': 'Enemies',

  'diff.latwy': 'easy',
  'diff.normalny': 'normal',
  'diff.trudny': 'hard',
  'diff.as': 'ace',

  'help.goal': 'Goal: hold the ZONE over the mountain for {min} min or wipe out the enemies. Watch out for the ground and for stalling in a hard turn. Stand still at the airfield for {s} s to get ammo, fuel and repairs.',
  'help.act.aim': 'Fly and aim',
  'help.act.fire': 'Fire',
  'help.act.zoom': 'Zoom',
  'help.act.pause': 'Pause menu',
  'help.act.mute': 'Mute sound',
  'help.act.pitch': 'Nose up / down',
  'help.act.roll': 'Roll left / right',
  'help.act.yaw': 'Rudder left / right',
  'help.act.throttle': 'Throttle up / down',
  'help.act.wep': 'WEP (emergency power)',
  'help.act.flaps': 'Flaps',
  'help.act.gear': 'Landing gear',
  'help.act.look': 'Look around',
  'help.act.scoreboard': 'Scoreboard',
  'help.act.netpanel': 'Network panel',
  'help.key.aim': 'Mouse (click the screen first)',
  'help.key.fire': 'Left mouse button or Space',
  'help.key.zoom': 'Right mouse button (hold)',
  'help.key.pause': 'Esc',
  'help.key.mute': 'M',
  'help.key.pitch': 'S / W or arrows',
  'help.key.roll': 'A / D or arrows',
  'help.key.yaw': 'Q / E',
  'help.key.throttle': 'Left Shift / left Ctrl',
  'help.key.wep': 'Left Shift at full throttle',
  'help.key.flaps': 'F (next position)',
  'help.key.gear': 'G (before landing)',
  'help.key.look': 'Left Alt (hold)',
  'help.key.scoreboard': 'Tab (hold)',
  'help.key.netpanel': 'N',

  'error.version': 'Game version mismatch — refresh the page.',
  'error.notHost': 'Only the host can do that.',
  'error.badCode': 'Invalid or unknown room code.',
  'error.full': 'The room is full.',

  'hud.alt': 'alt',
  'hud.climb': 'climb',
  'hud.throttle': 'thr',
  'hud.temp': 'temp',
  'hud.fuel': 'fuel',
  'hud.ctrl': 'ctrl',
  'hud.ammo': 'ammo',
  'hud.flaps': 'flaps',
  'hud.mouse': 'mouse',
  'hud.keyboard': 'keyboard',
  'hud.noWep': 'no WEP',
  'hud.flaps.torn': 'TORN OFF',
  'hud.gear': 'gear',
  'hud.gear.down': 'DOWN',
  'hud.gear.extending': 'extending',
  'hud.gear.retracting': 'retracting',
  'hud.gear.tooFast': 'too fast — slow below {kmh} km/h',
  'hud.gear.upAfterTakeoff': 'up after takeoff',
  'hud.service': 'service',
  'number.decimal': '.',
  'airfield.name': 'airfield',
  'airfield.ammo': 'ammo',
  'airfield.fuel': 'fuel',
  'airfield.repair': 'repairs',
  'landing.hint.gear': 'LOWER THE GEAR (G)',
  'landing.hint.gearNotDown': 'GEAR NOT DOWN — ADD THROTTLE',
  'landing.hint.sink': 'SINKING TOO FAST — NOSE UP',
  'landing.hint.noseHigh': 'NOSE TOO HIGH',
  'landing.hint.noseLow': 'NOSE TOO LOW',
  'landing.hint.bank': 'LEVEL THE WINGS',
  'landing.hint.drift': 'FLYING SIDEWAYS — STRAIGHTEN THE NOSE',
  'landing.hint.align': 'LINE UP WITH THE RUNWAY',
  'landing.hint.tooFast': 'TOO FAST — THROTTLE BACK, FLAPS DOWN (F)',
  'landing.hint.tooFar': 'NOT ENOUGH RUNWAY — ADD THROTTLE AND GO AROUND',
  'landing.hint.pullUp': 'NOSE UP — AIM HIGHER OR PRESS S',
  'landing.hint.taxi': 'TAXI TO THE RUNWAY FOR SERVICE',
  'landing.hint.stop': 'STOP — THROTTLE TO ZERO',
  'landing.hint.fire': 'FIRE — SERVICE STARTS WHEN IT IS OUT',
  'landing.hint.ready': 'READY FOR TAKEOFF — FULL THROTTLE',
  'landing.crash.gearUp': 'GEAR WAS UP',
  'landing.crash.gearMoving': 'GEAR NOT FULLY DOWN',
  'landing.crash.area': 'OUTSIDE THE AIRFIELD',
  'landing.crash.leftField': 'RAN OFF THE AIRFIELD',
  'landing.crash.sink': 'SINKING TOO FAST: {ms} m/s, LIMIT {max}',
  'landing.crash.noseHigh': 'NOSE TOO HIGH',
  'landing.crash.noseLow': 'NOSE TOO LOW',
  'landing.crash.bank': 'BANKED TOO FAR',
  'landing.crash.drift': 'LANDED SIDEWAYS',

  'flaps.schowane': 'retracted',
  'flaps.bojowe': 'combat',
  'flaps.pełne': 'full',

  'hud.warn.aileronsLocked': '   *** AILERONS LOCKED ***',
  'hud.warn.aileronsStiff': '   ! ailerons stiff — slow down !',
  'hud.warn.vneTear': '   *** Vne — WINGS WILL TEAR OFF ***',
  'hud.warn.vne': '   ! Vne — slow down !',
  'hud.warn.ammoEmpty': '   *** EMPTY ***',
  'hud.warn.low': '   ! low !',
  'hud.warn.fuelEmpty': '   *** ENGINE STOPPED ***',
  'hud.warn.engineCut': '   *** CUTTING OUT ***',
  'hud.warn.overheat': '   *** OVERHEAT ***',
  'hud.lowFps': 'GPU TOO SLOW',

  'hud.big.stall': 'STALL',
  'hud.big.buffet': 'BUFFET',
  'hud.big.vne': 'Vne EXCEEDED — FLUTTER TEARS THE WINGS OFF',
  'hud.big.greyout': 'GREYOUT — EASE OFF THE G',
  'hud.big.redout': 'REDOUT — STOP PUSHING',
  'hud.big.engineCut': 'ENGINE CUTTING OUT — NEGATIVE G',
  'hud.big.overheat': 'ENGINE OVERHEAT — REDUCE THROTTLE',
  'hud.big.noFuel': 'OUT OF FUEL — ENGINE STOPPED',

  'sb.title': 'Scoreboard',
  'sb.col.pilot': 'Pilot',
  'sb.col.kills': 'K',
  'sb.col.deaths': 'D',
  'sb.col.assists': 'A',
  'sb.col.plane': 'Aircraft',
  'sb.col.info': 'Info',
  'sb.col.zone': 'Zone',
  'sb.col.pts': 'Pts',
  'sb.col.ping': 'Ping',
  'results.draw': 'Draw',
  'results.enemiesWin': 'Enemies win',
  'results.reason.zone': 'Zone captured',
  'results.reason.enemiesOut': 'Enemies eliminated',
  'results.reason.teamOut': 'Your team was eliminated',
  'results.reason.bothTeams': 'Both teams eliminated',
  'results.reason.lastStanding': 'Last one standing',
  'results.reason.nobody': 'Nobody survived',
  'results.hideTable': 'Show or hide the table',
  'results.win': 'Victory',
  'results.playerWin': '{nick} wins',
  'results.backToLobby': 'Back to lobby',
  'results.backToSolo': 'Back to bot fight',
  'results.mainMenu': 'Main menu',

  'downed.hint': 'Steer the wreck: W/S/A/D and Q/E. Fire: Space.',
  'downed.hintSpinning': 'A wing is gone and the controls are dead. Fire: Space.',
  'downed.spectate': 'Spectate',
  'downed.scoreboard': 'Scoreboard',
  'downed.end': 'End mission',

  'pause.title': 'Pause',
  'pause.resume': 'Resume',
  'pause.end': 'End mission',
  'pause.backToLobby': 'Back to lobby',
  'pause.hintHumans': 'If you leave, the match goes on without you. You will join the next one.',
  'pause.hintSolo': 'If you leave, the fight ends and you return to its settings.',
  'pause.hintBots': 'If you leave, the match ends and you return to the lobby.',

  'zone.own': 'CAPTURING ZONE',
  'zone.enemy': 'ENEMY CAPTURING ZONE',
  'zone.contested': 'ZONE CONTESTED — paused',
  'zone.neutral': 'ZONE OPEN — fly over the mountain',
  'zone.enemyLabel': '◀ ENEMY',
  'zone.youLabel': 'YOU ▶',
  'zone.target': 'target {clock}',

  'zone.engine': 'ENGINE',
  'zone.cockpit': 'PILOT',
  'zone.tank': 'TANK',
  'zone.wing': 'WING',
  'zone.tail': 'TAIL',
  'zone.fire': 'FIRE',
  'dmg.fire': '🔥 FIRE',
  'dmg.leak': '⛽ LEAK',
  'dmg.pilot': '✚ PILOT',
  'dmg.integrity': 'struct. {pct}%',

  'death.shotDown': 'SHOT DOWN',
  'death.collision': 'COLLISION',
  'death.crashed': 'CRASHED',
  'death.engineFire': 'ENGINE FIRE',
  'death.structural': 'STRUCTURAL FAILURE',
  'death.withModule': '{base} — {module}',
  'feed.teammate': ' (teammate!)',
  'feed.kill': '✕ {killer} → {victim}{teamkill}',
  'feed.death': '✕ {victim} — {reason}',
  'feed.reason.collision': 'collision',
  'feed.reason.flak': 'ground fire',
  'feed.reason.overheat': 'engine fire',
  'feed.reason.structure': 'structural failure',
  'feed.reason.crash': 'crash',

  'info.botLevel': 'level: {level}',
  'info.botLevelUnknown': 'level: —',
  'info.arrows': 'arrows: {state}',
  'info.on': 'on',
  'info.off': 'off',

  'alert.spectating': 'SPECTATING',
  'alert.spectatingWho': 'SPECTATING: {name}',
  'alert.spectateSwitch': '{who}   [LMB] switch aircraft',
  'alert.arenaEdge': 'MAP EDGE IN {m} m — YOU WILL BE MOVED',

  'loading.connecting': 'Connecting to server',
  'loading.world': 'Loading',
  'loading.models': 'Loading aircraft: {ready} of {total}',

  'conn.reconnecting': 'Reconnecting',
  'conn.reconnectingMsg': 'You will be back in your aircraft shortly. Trying for another {s} s.',
  'conn.errorHead': 'Connection error',
  'conn.tryAgain': 'Try again',
  'conn.closedHead': 'Disconnected',
  'conn.reconnect': 'Reconnect',
  'conn.msg.error': 'Could not reach the game server.',
  'conn.msg.shutdown': 'The game server is restarting. Try again in a moment.',
  'conn.msg.closed': 'The connection to the server was lost.',

  'webgl.head': '3D graphics unavailable',
  'webgl.body': 'The browser lost the WebGL context or does not support it. Check that hardware acceleration is enabled and refresh the page.',
  'webgl.refresh': 'Refresh',

};

const DICT: Record<Lang, Record<MessageKey, string>> = { pl, en };

let current: Lang = loadLang();
const listeners = new Set<() => void>();

function loadLang(): Lang {
  try {
    const raw = localStorage.getItem(LANG_STORAGE_KEY);
    return raw === 'en' ? 'en' : DEFAULT_LANG;
  } catch {
    return DEFAULT_LANG;
  }
}

function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    /* localStorage niedostępny (tryb prywatny) — pomiń */
  }
}

/** Bieżący język interfejsu. */
export function getLang(): Lang {
  return current;
}

/** Zmienia język, zapisuje wybór i powiadamia subskrybentów (re-render statycznych tekstów). */
export function setLang(lang: Lang): void {
  if (lang === current) return;
  current = lang;
  saveLang(lang);
  for (const cb of listeners) cb();
}

/** Rejestruje callback odświeżający statyczne teksty modułu przy zmianie języka. */
export function onLangChange(cb: () => void): void {
  listeners.add(cb);
}

/** Tłumaczenie klucza w bieżącym języku; `{param}` podmieniane wartościami z `params`. */
export function t(key: MessageKey, params?: MsgParams): string {
  let s: string = DICT[current][key];
  if (params) {
    for (const k of Object.keys(params)) {
      s = s.split(`{${k}}`).join(String(params[k]));
    }
  }
  return s;
}
