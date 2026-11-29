# Rozšířená diagnostika senzorů — 29. 11. 2026

Navazuje na PR #224. Primární původní archiv GW3000; žádné DB zápisy, nové granty ani produkční změny. Samostatný GW1000 zdroj není součástí této změny.

## Baterie
V originálním schématu existuje šest sloupců: ws80_batt, soilMoistBatt1, pm25_Batt1, lightning_Batt, batteryStatus1, batteryStatus2. Read-only audit 30 dní: 8634 řádků s usUnits=16, WS80 3.20–3.28, půdní baterie 1.3, PM2.5 a lightning 5, obecný kanál 1 v 0–1. WH31 ch2 signal nemá za zkoumané období žádnou hodnotu. Dokumentace Ecowitt HTTP API V1.0.5 (2025-10-08) rozlišuje napětí a úrovně baterie, ale místní WeeWX field map nebyla doložena. Proto raw, zvlášť popsané pravděpodobné napětí a stavové hodnoty, bez procent, falešných alarmů nebo domyšlené jednotky. 6h/24h/72h/7d, vlastní osa baterie, NULL/gaps/0 zachovány.

## Časové pokrytí
Jedna dávka pro 30 elapsed days, maximálně 10000 řádků, pouze pevně allowlistované existující sloupce a indexované hranice dateTime. Jedna 5min cache a souběžné sdílení. Cutoff = poslední 5min hranice minus 5min grace, nezávisle na posledním řádku; absence archivu tedy není skryta. 24h, 168h, 720h mají stejný cutoff (nejde o kalendářní den).
- WS80: windSpeed; nula je skutečné měření. WH31 ch1/ch2 a WH51 ch1: signal. WH26/WH40/WH41/WH57: RSSI (jen diagnostický údaj, nikoli důkaz živého příjmu).
- Intervaly WeeWX (start,end] se oříznou na okno a předchozí konec, bez dvojího započtení. Available = přítomná konečná hodnota, missing = existující řádek bez hodnoty, unknown = chybí archiv nebo sloupec. Pokrytí = available / délka okna. Pokud není žádný důkaz hodnoty, nezaměňovat za offline nebo instalaci.
- Hodinová osa ukazuje podíly sekund ve třech třídách, ne pořadí uvnitř hodiny. Posledních 5 souvislých mezer má přesné časy archivních intervalů, ne přesný okamžik RF výpadku. Místní zobrazení Europe/Prague, výpočet UTC.

## Korelace
Pearson r z platných současných dvojic v řádcích; n je počet dvojic, minimum 30, konstantní řada nemá r. Teplota a RH normalizovány podle usUnits každého řádku, mimo fyzikální rozsah nebo neznámé jednotky vyřazeny. WS80 RSSI vyžaduje dostupné windSpeed, WH31/WH51 RSSI odpovídající signal; u ostatních RSSI nelze potvrdit čerstvost. Bez interpolace, kauzálního tvrzení, p-hodnot či tvrzení o nezávislosti vzorků.

## Ověření
API a klientské unit testy, syntetická izolovaná MariaDB, OpenAPI, cílený Chromium fixture na 390/1440px (lazy load, baterie, timeline, přepínání bez fetch, overflow). CI a skutečné DEV nasazení nejsou prokázány vytvořením PR; ověřit zvlášť.
