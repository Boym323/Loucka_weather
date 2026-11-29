# Počasí Loučka – testovací Astro frontend

## Rozšířená diagnostika senzorů (29. 11. 2026)

Na `/senzory/` v Signál, baterie a diagnostika: bateriové průběhy, tabulka 24 h / 7 d / 30 d, hodinová časová osa s posledními pěti mezerami, Pearsonova korelace RSSI/signal s venkovní teplotou a vlhkostí. Jeden cached endpoint pro všechny tři intervaly, přepínání bez dalšího requestu. Stavové bateriové kódy nejsou volty a RSSI není důkaz příjmu. Metodika v `docs/SENSOR_ANALYSIS_2026-11-29.md`. CI a DEV ověřit.

## Technické grafy rádiového signálu (29. 11. 2026)

V `/senzory/` pod Signál, baterie a diagnostika jsou grafy všech dostupných RSSI a signal kanálů GW3000, 6/24/72 hodin nebo 7 dní. Jediný dávkový read-only endpoint `/api/v1/diagnostics/signals/history` se načítá po otevření sekce, s omezením a sdílenou cache. Surová diagnostika není důkaz online stavu, NULL se nepřevádí na nulu a mezery se nespojují. GW1000 vyžaduje zvlášť ověřený SELECT-only zdroj; žádná změna grantů. CI/DEV ověřit samostatně.

## Atlas – dostupnost historické vlhkosti (12. 11. 2026)

V kapitole Trendy (`/klimatologie/trendy/#vlhkost-archiv`) lze vybrat dokončený rok od 2009 a načíst dvanáct měsíčních přehledů původní RH. Rozlišují dostupný denní souhrn, chybějící den a podezřelý/neplatný souhrn; nevyjadřují počet surových 5min měření. Samostatné časové pokrytí z `annual-matrix` může být nezjištěné. Rok 2022 připomíná známé výpadky a dubnové zamrzlé čidlo. Všechny dotazy používají pouze `dataset=original`, začínají až po stisku tlačítka a nepřidávají API. Žádné privátní odhady nejsou zveřejněny. Nové unit a browser testy; metodika v `docs/ATLAS_HUMIDITY_COVERAGE_2026-11-12.md`. Stav skutečného dev nasazení ověřit samostatně.

**Aktuální vývoj: 1. 11. 2026.** Web vzniká podle uživatelem schváleného devítipanelového tmavého vizuálního návrhu. Testovací náhled: https://dev.pocasi-loucka.eu/. Není to veřejná produkce. Všechny změny do main se sestavují a nasazují přes LXC automaticky; přesná zveřejněná revize je vidět ve webové patičce a v /deployment.json.

## Elegantní větrná růžice 2.0 (7. 11. 2026)

V přehledu i v detailu aktuálních měření používá větrná růžice SVG ciferník
s jemným prstencem, 8 směrovými ryskami a značkou, která **ukazuje, odkud vítr
vane**. Uprostřed je směr ve stupních a jeho česká 16směrná zkratka;
rychlost a nárazy jsou v samostatných malých kartách s uvedením původu
každé veličiny (živá GW3000 nebo archiv WeeWX). Při chybějícím směru
se značka skryje a zobrazí se „—“, nikoli náhradní sever. Při změně
směru přes sever se značka otočí nejkratší cestou; při požadavku
`prefers-reduced-motion` bez animace.

Styly jsou izolovány v `src/styles/wind-compass-v2.css` až za ostatními
vrstvami, aby zachovaly responzivitu a světlý/tmavý/automatický režim.
Používají **stávající** read-only `/api/v1/current` a ověřené
`loucka:live-observation` / `loucka:live-expired` události. Žádné
změny API, původní databáze nebo stanice. Prohlížečový CI test
`scripts/wind-compass-browser-check.mjs` pouští na obou stránkách
jen syntetické browser-only vzorky, testuje 390/1440 px, oba motivy,
otáčení přes sever, nepřítomnost hodnoty a fallback na archiv.
Artefakt `evergreen-layout-audit` obsahuje porovnatelné screenshoty.

## Klimatologický atlas – etapa II (7. 11. 2026)

Druhá etapa rozšiřuje stávající kapitoly bez změn na serveru nebo
ve zdrojové MariaDB:

- **Srovnání sezón**: pod dřívějším porovnáním je žebříček všech
  *dokončených* jarních, letních, podzimních a zimních období. Čerpá
  **jediný read-only** `/api/v1/climate/temperature-years`, používá
  časově vážený průměr platně měřených dnů. Do pořadí vstupují pouze
  sezóny s alespoň 90 % platných kalendářních dnů a 90 % skutečného
  času. Jednotlivý den musí mít minimálně 80 % časové úplnosti;
  `partial`, `missing`, `suspect` záznamy se nepočítají. Nekompletní
  sezóny jsou samostatně vysvětlené, lze z tabulky přímo nastavit
  porovnání dvou sezón. Správně zohledněno CET/CEST a zimy přes roky.
- **Extrémy**: čtyři známé předběžné denní rekordy mají akci
  `Průběh dne`. Detail načte jediný omezený read-only `/api/v1/history`
  s `resolution=raw` a příslušnou veličinou a místním kalendářním dnem
  (23/24/25 hodin, nepřesahuje 1000 bodů). Pro teploty/nárazy je
  přerušovaný průběh, pro intervalové srážky sloupce. Denní souhrn
  automaticky nepotvrzuje přesný čas extrému; nedostupná intervalová
  data nevytvářejí umělou křivku.
- **Ročenka**: dva responzivní, tisknutelné SVG měsíční sloupcové grafy
  teploty a srážek z **již načtených** denních souhrnů. Graf vykresluje
  jen měsíce s alespoň 80 % platných dnů; řádná nula 0 mm se zachová,
  neúplný měsíc má samostatný přerušovaný symbol. Tisk A4 obsahuje
  grafy, plný datový přehled a metodiku; export je nativní dialog
  prohlížeče, nikoliv serverově generované PDF.

**Ověřování**: `frontend/tests/climate-atlas-chapter-two.test.mjs`
kontroluje zimní překryv, přestupný rok, CET/CEST, nulové a neplatné
hodnoty, hranice pokrytí a čitelnost vstupů grafů;
`frontend/scripts/climate-atlas-browser-check.mjs` má izolované
prohlížečové fixture v obou motivech a šířkách, porovnání, detail
extrému, tiskový režim a screenshoty všech pěti kapitol. Stále jde
o historický archiv bez dokončené forenzní kontroly a nikoliv
o standardní klimatologický normál.

## Klimatologický atlas – etapa I (7. 11. 2026)

Atlas rozšiřuje existující `/klimatologie/` o redakčně pojatý přehled a
čtyři samostatné kapitoly, zatímco **původní anchors** a komponenty
`ClimateDashboard`, `AllYearsTemperature`, `YearComparison` zůstávají
funkční na původní stránce:

- `/klimatologie/extremy/` – ověřený *původ* a **předběžné** hodnoty
  `GET /api/v1/climate/records`, čtyři extrémy, časová osa a počty
  charakteristických teplotních dní. Nikoli definitivně potvrzené rekordy.
- `/klimatologie/trendy/` – `GET /api/v1/climate/annual-matrix`
  (outTemp, rain, windSpeed); graf a tabulka všech let včetně pokrytí.
  Popisný Theil–Senův sklon vzniká pouze z nejméně 8 dokončených roků
  v rozmezí nejméně 10 let, s min. 90 % platných dnů a u průměrných
  veličin i prokazatelným časovým pokrytím 90 %. Jde o popisné lokální
  měření, **ne statistickou významnost ani WMO 30letý normál**.
- `/klimatologie/sezony/` – čtyři meteorologické sezóny, dvě dokončené
  sezóny z originálního `GET /api/v1/history` (daily, outTemp/rain);
  zima prosinec–únor přes hranici roku, CET/CEST, 29. únor zvlášť;
  průměry a součty společných platných dnů, nejméně 80 % společného
  kalendáře pro porovnávací rozdíl. Každé období má samostatně uvedené
  pokrytí; chybějící srážky nejsou nuly.
- `/klimatologie/rocenka/` – výběr dokončeného roku, 3 konsolidované
  roční souhrny a jen 2 denní API dotazy pro 12měsíční tabulku.
  Automatické formulace jen při dostatečné úplnosti, náhled A4
  a `window.print()` jako tisk / **Uložit do PDF** přes systémový dialog.
  Nejde o serverově generovaný PDF soubor.

Atlas nepřidává endpoint ani nezapisuje do originální/rekonstruované
MariaDB, WeeWX či GW3000. Před nasazením se ověří CI, 15 tras v browser
smoke, 60 variant v axe-core (15 tras × 2 šířky × 2 barevné motivy) a
izolovaný browser fixture test `scripts/climate-atlas-browser-check.mjs`.
Browser fixture není živá data meteostanice. V důsledku nehotové
forenzní rekonstrukce i změn čidel jsou všechny historické závěry
orientační. Další etapa může dodat serverový agregovaný sezónní kontrakt,
schválené QC a strukturovanou tiskovou ročenku s archivními fotografiemi.

## Vzhled: automatický den/noc podle Loučky (7. 11. 2026)

V horní liště je třípolohová volba `Automaticky / Světlý / Tmavý`. Nová
instalace bez nastavení používá `Automaticky`, jehož den/noc se řídí
východem a západem Slunce pro Loučku (49.170035° N, 17.876076° E) ze
stejné funkce `solarDay()` jako karta „Slunce a Měsíc“. Intervaly jsou
počítané v čase `Europe/Prague`; změny CET/CEST jsou pokryty testy.
Otevřený web průběžně přehodnocuje stav, po probuzení karty ihned, bez
HTTP dotazů, geolokace, přístupu ke GW3000 či databázi.

Ruční volby zůstávají uloženy pod existujícím klíčem `loucka-theme`
(`light`/`dark`), `auto` je nová hodnota; staré ruční volby se
nepřepisují. Globální grafy dostávají událost `loucka:theme-change`
jen pokud se reálně změní světlá/tmavá paleta. Kvůli konzistentním
screenshotům prohlížečové regresní testy explicitně volí světlý motiv;
samostatné regresní testy ověřují automatický přechod při východu/západu.

## Automatická kontrola přístupnosti – 7. 11. 2026

GitHub CI v samostatném **lokálním Astro preview** používá Playwright + pinned axe-core 4.14.0 a kontroluje všech 11 tras na šířkách 390 a 1440 px **ve světlém i tmavém motivu** (celkem 44 kombinací). Na mobilní klimatologii otevře i navigační menu. Kontroluje pravidla WCAG 2.0/2.1/2.2 úrovní A a AA. Každý běh ukládá strukturovaný artefakt `wcag-browser-audit` s identifikátory pravidel, elementy a popisem porušení. Kritická a závažná porušení znamenají selhání CI; mírnější nálezy se reportují bez automatického schválení.

Jde o **automatický podmnožinový test**, nikoli plnou certifikaci WCAG či test VoiceOver/Safari. API odpovědi a čerstvost meteorologických hodnot se ověřují v odděleném veřejném smoke; lokální prohlížečový a11y test neprovádí zápisy do DB ani do GW3000.

## Vizuální stabilizace – 2. 11. 2026

Poslední celoplošné doladění pracuje s **11 stránkami** v šířkách 1440 px a
390 px. Barevná paleta a původní komponenty zůstávají v `src/styles/global.css`;
nové sjednocené responzivní korekce jsou izolované v
`src/styles/refinement.css`, importovaném po globálním CSS v BaseLayout.

Zaměření:
- přehledné spodní tři panely úvodu (graf / kamera / radar) bez nevyužité výšky;
- čitelné ovládání grafů a legendy, konzistentní klimatické a senzorové karty;
- kamera: chybový/pending stav miniatur, který neskrývá původní odkaz na JPEG;
- sjednocení mapových vrstev a informačních panelů a přístupné doplňující
  odkazy na stavové stránce;
- kontrola responzivity, horizontálního přetékání, runtime JS výjimek a
  lokálního načítání všech obrazovek v `scripts/preview-visual-check.mjs`.

Referenční návrh je slovně popsán v `FRONTEND_SPEC.md`. Originální schválené
screenshoty návrhu nejsou v repozitáři, proto **nelze deklarovat pixelovou
shodu**. GitHub Actions ukládá screenshoty nasazeného webu; dynamické
meteorologické hodnoty se v pixelových regresích neporovnávají.
Vizuální změny nemění původní DB, QC, GW3000 ani API; čerstvost archivního
snímku zůstává explicitně neověřená.

## Atlas Minimal — schválený návrh (2026-11-02)

Vizuální implementace používá Astro a existující Fastify API. Nové rozvržení úvodu
je v `src/pages/index.astro`, design tokeny a rozvržení v
`src/styles/atlas-minimal.css` (načítá se za `global.css` a
`refinement.css`). Výchozí motiv je **Automaticky** – světlý mezi vypočteným východem a západem
Slunce v Loučce, jinak tmavý. Volby **Světlý** a **Tmavý** jsou trvalé a
původní uložený tmavý motiv zůstává zachován. Výpočet používá přesný okamžik
z browseru a datum v časovém pásmu `Europe/Prague`; jde o přibližný astronomický
model (terén a počasí mohou viditelné světlo ovlivnit), nikoli měření senzorem. `public/atlas-hills.svg` je deklarovaná ilustrace,
nikoliv aktuální fotografie.

Úvod se skládá z modulů `CurrentPanel`, `DailySummaryStrip`,
`LocalWarnings`, `HistoryChart`, `ForecastPanel`,
`OverviewReadings` a `RadarPanel`. Každý používá dosavadní skutečný
zdroj dat. Chybějící/podezřelé měření se nezobrazuje jako 0, přepnutí
na GW3000 se provádí jen při čerstvém live eventu a modelová předpověď
je odlišena od měření. Čas pořízení fotografie kamery je neověřený.
`frontend/scripts/preview-visual-check.mjs` kontroluje novou geometrii
na desktopu i mobilu.

Vizuální vzhled je nutno ověřovat na nasazeném testovacím serveru, protože
schválený generovaný obrázek byl koncept, nikoliv zdroj strukturovaných
komponent ani skutečných měření. Zdroj `atlas-minimal.css` lze v další
iteraci po ověření konsolidovat s historickými styly.

## Příkazy a nasazení

Použij Node.js 24. Pro lokální vývoj:

    cd frontend
    npm ci
    npm run check
    npm test
    npm run build
    npm run dev

Služby LXC, atomické vydávání, časovač a Nginx jsou v [deploy/lxc/README.md](../deploy/lxc/README.md). Skript je read-only vůči produkční WeeWX MariaDB. Pro nasazení nejsou potřebné ruční restarty.

## Funkční moduly na testovacím webu

- **Přehled:** fotografie ze západní webkamery; meteorologické karty z Fastify /api/v1/current (poslední archivní měření), kompaktní historie z /api/v1/history, šesti­denní **modelová** předpověď Open-Meteo, RainViewer historické radarové snímky nad OpenStreetMap, informace o posledním zveřejněném commitu.
- **Aktuálně:** podrobné metriky GW3000/WeeWX, větrná růžice z archivního windDir, graf nárazů větru, doplňková data a přehled dalších **archivních kanálů** (bez neověřeného fyzického mapování).
- **Grafy:** interaktivní ECharts s libovolným kalendářním obdobím do dvou let, dvěma porovnávanými veličinami, zoomem a CSV exportem; rychlý graf 24 h, intervalové srážky a archivní tabulka.
- **Klimatologie:** skutečný klient /statistics/yearly a /monthly, výběr roku, roční souhrny, měsíční teploty/srážky/vítr a orientační denní extrémy. Výsledky závisí na dostupnosti denních souhrnných tabulek; datum a úplnost jsou vždy uvedeny.
- **Kamera:** aktuální JPEG západní kamery, ruční obnova, informace o směru a archivních měřeních. Stáří snímku **není potvrzeno**, archiv snímků a časosběr zatím nejsou připojeny.
- **Mapy:** časová osa nedávných historických radarových snímků RainViewer, ovládání snímků, podklad OpenStreetMap. Ostatní mapové vrstvy zatím nejsou připojené.
- **Senzory:** archivní kanály z /current a oddělený auditovaný fyzický inventář /sensors. Současný inventář je prázdný; archivní hodnoty **nepotvrzují polohu, model, RSSI, baterie ani online stav jednotlivých čidel**.
- **O projektu:** meteorologická stanice, zdroj a vlastnosti dat, skutečně nasazená revize a čas.
- **Mobilní zobrazení:** vlastní menu, responzivní gridy podle návrhu. Testováno přes Playwright 390×844, desktop 1440×900.

## Nezávislé ověřování aktuálně nasazeného webu

GitHub Actions workflow [.github/workflows/preview-visual-smoke.yml](../.github/workflows/preview-visual-smoke.yml):
- po push do main s frontend změnou (čeká na odpovídající SHA v /deployment.json),
- denně v 08:23 UTC,
- ručně přes workflow_dispatch.

S Chromium Playwright kontroluje všech osm URL na desktopu a mobilu, HTTP 200, JavaScript výjimky, horizontální přetékání, /api/v1/readyz a /deployment.json. Z každého běhu vzniká artefakt **preview-screenshots** s 16 screenshoty, dostupný sedm dní. Externí Open-Meteo a RainViewer mají fallback a mohou být dočasně nedostupné; workflow loguje jejich stavy. Toto je skutečná prohlížečová kontrola **nasazeného webu**, nikoli pouze Astro build.

API v1 nyní implementuje `/current`, raw/hodinovou/denní `/history` s `resolution=auto`, denní/měsíční/roční statistiky a archivní SSE refresh. Frontend tyto endpointy využívá; dostupnost každého souhrnu je ověřována zvlášť. Ke skutečným statistickým výsledkům musí mít runtime read-only účet oprávnění SELECT také k příslušným tabulkám `archive_day_*`. Připojení a výsledky kontroluje samostatný veřejný Playwright test. [Produktový kontrakt](../docs/API_V1_PRODUCT_CONTRACT.md) popisuje implementaci i otevřené provozní požadavky; metodika souhrnů a jejich meze jsou v [auditu](../WEEWX_DAILY_SUMMARIES_AUDIT.md).



## Stav integrace po rozšíření API (1. 11. 2026)

- **Klimatologie:** /klimatologie/ čte skutečné /api/v1/statistics/yearly a /monthly. Tabulka ročních souhrnů, průměrné měsíční teploty, srážky, vítr a výběr roku jsou napojené na API; dostupnost výsledků závisí na produkčních denních tabulkách archive_day_* a jejich SELECT oprávněních. Historické extrémy zůstávají před QC jen orientační. Neúplné údaje se nikdy nevymýšlejí.
- **Grafy:** /grafy/ nabízí vlastní kalendářní rozsah, dvě veličiny na oddělených osách, časový zoom a CSV export skutečných bodů. Rozlišení raw/hourly/daily se vybírá podle rozsahu, hranice dnů jsou Europe/Prague včetně DST.
- **Aktuálně:** na úvodu i detailu dnešní minimum/maximum teploty a dnešní srážky z denního statistického API; SSE reaguje na skutečné změny archivu (nikoliv sekundové LOOP živé vysílání).
- **Senzory:** inventář /api/v1/sensors je oddělen od archivních kanálů /current; API dosud publikuje prázdný fyzický seznam, takže polohu, hloubky, baterie a RSSI nelze bez důkazů uvádět.
- **Kamera:** frontend čte /api/v1/camera/status, avšak aktuální API vrací disabled; externí západní JPEG je dostupný samostatně. Archiv snímků, časosběr a ověřený čas pořízení zatím nejsou implementované v datovém zdroji.
- **Neexistující zdroje:** sluneční svit v hodinách není totéž jako sluneční záření ve W/m²; sníh a oficiální výstrahy ČHMÚ nejsou dostupné v současném kontraktu a web je neprezentuje jako naměřené.
- **Testy:** CI používá npm ci, astro check, unit testy, build a prohlížečový Playwright smoke všech 8 veřejných stránek; ten nyní diagnostikuje i roční statistiku. Automatický LXC deploy ukazuje faktický commit v /deployment.json.
- **Bez zápisu do produkční DB:** web i API jsou read-only, případná rekonstrukce historických dat má vlastní oddělený postup.

## Důležitá otevřená práce

- **Provoz klimatologie:** UI je napojené; zbývá potvrdit nasazení agregovaného API v LXC, existence a SELECT granty tabulek archive_day_* a úplnost/QC historických dat.
- **Víceřadé grafy:** dvě veličiny, datum a CSV nyní fungují; dlouhé souvislé období 2009–2026 zatím vyžaduje postupné stránkování dat.
- **Senzorová diagnostika:** ověřit fyzické mapování, instalaci, údaje o bateriích, RSSI a čas výpadků.
- **Kamera:** nezávislý čas snímku, archiv, časosběr.
- **Výstrahy ČHMÚ a další mapové vrstvy:** přímé zdroje a jejich podmínky nejsou zatím zprovozněny. Neprezentujeme stav výstrah jako nulový bez ověření.
- **Zdrojové podmínky:** Open-Meteo a RainViewer mají omezení licencí a typu použití; před veřejným komerčním provozem je nutné ověřit práva a kvóty, případně přejít na autorizované poskytovatele.
- **Bezpečnost:** preview je určeno k vývoji a má být chráněno přes NPM Access List. Není to produkčně hardenované API.

Změny zapisuj i do [changelogu](../CHANGELOG.md). Vždy odliš stav v GitHubu, stav CI a verzi **fakticky nasazenou na LXC**.

## Vizuální návrh – interakce doplněné 1. 11. 2026

- **Mobil:** spodní navigační lišta pro pět hlavních sekcí, ostatní stránky zůstávají dostupné přes horní menu.
- **Mapy:** časová osa dostupných snímků RainViewer a skutečně funkční přepínač radarové vrstvy. Nepřipojené meteorologické vrstvy nejsou falešně aktivní.
- **Kamera:** ruční aktualizace nebo volitelné obnovování po 60 sekundách (pouze ve viditelné kartě), fullscreen. Čas stažení obrázku neznamená čas jeho pořízení.
- **Senzory:** trendová SVG 24 h ze skutečných archivních bodů. Mezery se nepropojují. Bez měření se zobrazí nedostupný stav.
- **Klimatologie:** vedle měsíčních grafů také tři menší šestileté souhrny založené na ročních statistikách API.
- **Testy:** Playwright vyžaduje viditelnost mobilního menu, tři roční klimatologické grafy, prvky kamery, přepínač radarové vrstvy a trendové kontejnery senzorů.

Nezávislé blokery před publikací jako kompletního produktu: ověřený archiv fotografií a časosběr, určení času vzniku JPEG, registry fyzických čidel a telemetrie RSSI/baterií, lokálně validované výstrahy CAP ČHMÚ, případně další licenčně a technicky ověřené mapové vrstvy.


## Ověřené rozšíření: archiv kamery, čidla, lokální CAP, modelové vrstvy a klima

- Kamera: plnohodnotná galerie archivovaných skutečných JPEG a denní MP4 time-lapse z časovače na staging LXC. Bez spuštění časovače galerie pravdivě hlásí prázdný archiv. Čas na fotografii = archivace/stáhnutí, nikoli čas expozice.
- Senzory: `/api/v1/diagnostics/sensors` čte pouze stávající povolené diagnostické kanály z produkčního archivu WeeWX. Jde o surové hodnoty a předběžné mapování, nikoli potvrzené RSSI v dBm či procenta baterie.
- Výstrahy: oficiální ČHMÚ CAP XML `XOCZ50_OKPR.xml`, zpracování pro CISORP `7209`, expirační časy a fallback při neověřené geokódované oblasti. Zdroj se získává samostatnou Python službou na LXC, nikoli klientským CORS voláním.
- Klimatologie: integrál záření (kWh/m²) s uvedením pokrytí a počet mrazových dnů z původních denních minim. Obě statistiky jsou **odvozené**; nejsou to naměřené hodiny slunečního svitu ani výška sněhu.
- Mapy: vedle historického radaru RainViewer se zobrazují volitelné vzorkované hodnoty teploty a větru z předpovědního modelu Open-Meteo, jasně oddělené od staničních měření.
- Nepotvrzené historické snímky, sněhová pokrývka a dobu slunečního svitu web nedoplňuje syntetickými hodnotami.

Archivační galerie navíc podporuje výběr konkrétního UTC dne za posledních 35 dní a stránkování jednotlivých JPEG. Sběr zůstává opt-in a bez sběrné služby budou výsledky prázdné.
