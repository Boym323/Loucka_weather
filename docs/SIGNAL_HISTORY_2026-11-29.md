# Historie signálu — 29. 11. 2026

## Motivace
Při výpadcích WS80 ve dnech 27.–29. 11. chybělo v původním archivu GW3000 411 záznamů rychlosti větru; 387 má přesnou nenulovou časovou shodu ve druhém archivu GW1000. Během posledního dlouhého výpadku (19:00 až 07:40 CET, čas konce záznamu) bylo z 153 chybějících řádků v druhém archivu dostupných 142. To podporuje hypotézu rádiového přenosu, nikoli důkaz konkrétní fyzické příčiny. Žádný import ani oprava dat.

## Implementace
- Pevný seznam 7 RSSI a 4 signal sloupců, ověřený proti information_schema; runtime vybírá jen přítomné sloupce.
- Bounded SELECT-only dotaz do již nakonfigurovaného původního archive, 2500 řádků max; při překročení 503 místo tichého zkrácení. Čtyři časové rozsahy 6/24/72/168 hodin, sdílené in-flight/cache 60 s, žádná změna práv.
- Všechny řádky/NULL a časové značky zachovány. Nula je hodnota, nikoli chybějící údaj. Grafy nespojují nepokryté intervaly; společná stupnice skupiny. RSSI může být poslední uložená hodnota i během výpadku; stupnice raw, dokud nejsou jednotky ověřené. Žádný falešný online stav ani odhad počtu paketů.
- Na DEV senzory se načte po otevření diagnostiky, jeden společný požadavek, lehké SVG bez nové knihovny, světlý/tmavý motiv, místní čas Europe/Prague. Zůstává zachován stávající přehled posledních baterií.
- GW1000: v dalším kroku samostatně ověřit mapování signal1..signal8, read-only oprávnění a případně zdroj s oddělenou identitou; tento PR nepřistupuje k druhému archivu z veřejného API a nemění granty.

## Akceptace
Unit testy API (cache, povolená období, NULL/0, 503 a chybná data), frontend (mezery a validace), aktualizovaný OpenAPI kontrakt. Před merge ověřit build, CI a vizuální kontrolu mobil/desktop na DEV; po merge přesný deployment SHA a data. Stav dosud kandidát, produkční web a DB nedotčeny.
