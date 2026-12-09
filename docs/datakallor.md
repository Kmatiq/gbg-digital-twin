# Datakällor

Verifierat 2026-11-25. Området utökat till 5 × 5 km (EPSG:3007 145700–150700 E, 6396350–6401350 N) 2026-12-09, med samma mittpunkt som tidigare. Data delas i rutor om 1 × 1 km (se nedan, "Rutor och detaljnivå"). Alla källor laddas ner och förprocessas med skripten i `scripts/` till filer i `public/data/`. Webbläsaren gör inga anrop till källorna, så CORS spelar ingen roll i etapp 1.

| Källa | Används till | Format, CRS | Licens | Uppdatering | Åtkomst |
|---|---|---|---|---|---|
| Göteborgs Stad, **baskarta** ([produktbeskrivning](https://opengeodata.goteborg.se/files/baskarta/baskarta_dwg_v2_sv.pdf)) | Takhöjder (takkonturer i 3D), kantsten, spårvagnsspår, perronger, träd (9 954 st), belysningsstolpar | SHP (PolyLineZ/PointZ), EPSG:3007 SWEREF 99 12 00, RH 2000 | CC0 | Dagligen | `https://opengeodata.goteborg.se/downloads/baskarta/baskarta_shp_v2.zip`, 700 MB, hela kommunen. DWG-länken i produktbeskrivningen ger 404, SHP-versionen fungerar. |
| Göteborgs Stad, **ortofoto 2021** ([produktbeskrivning](https://opengeodata.goteborg.se/files/ortofoto/2021/ortofoto_2021_sv.pdf)) | Flygfoto på mark och tak | GeoTIFF RGB 0,25 m, 1×1 km-rutor, EPSG:3007 | CC0 | Fotograferat 2021 (nyaste årgången som går att ladda ned, 2022 och 2023 ger 404) | `https://opengeodata.goteborg.se/downloads/ortofoto/2021/ortofoto_2021_639_14.zip` (3,9 GB) och `..._640_14.zip` (4,3 GB). `scripts/fetch-zip-range.py` läser zip-filerna med HTTP range-anrop och hämtar bara rutorna 6397–6400 × 146–149 (16 rutor, cirka 650 MB). Lantmäteriets ortofoto (STAC `orto-g2-2026`, CC BY 4.0) kräver inloggning. |
| Göteborgs Stad, **höjdmodell 2022** ([produktbeskrivning](https://opengeodata.goteborg.se/files/hojdmodell/2022/hojdmodell_2022_sv.pdf)) | Markyta, husens markhöjd, vattenytor | GeoTIFF 0,5 m, Float32, 1×1 km-rutor, EPSG:3007, RH 2000 | CC0 | Laserskanning maj 2022 | `https://opengeodata.goteborg.se/downloads/hojdmodell/2022/hojdmodell_2022_639_14.zip` och `..._640_14.zip` (10×10 km-paket). Rutorna norr om 6400 km (Hisingssidan) läses ur 640-paketet med HTTP range-anrop (`scripts/fetch-zip-range.py`). |
| **OpenStreetMap** | Husens fotavtryck, namn, adresser och byggår, gatunät med namn, hastighet och riktning, hållplatser och linjer (route-relationer), parker, torg, trafiksignaler och skyltar, tunnlarnas sträckning, namn och lägen för etiketter | OSM XML, WGS84 | ODbL, kräver "© OpenStreetMaps bidragsgivare" | Löpande | OSM API 0.6 `/map` i 6 × 6 rutor (`scripts/fetch-osm.mjs`). Overpass och Geofabrik gick inte att nå från byggmiljön. |
| **SGU jordartskarta 1:25 000–1:100 000** | Jordart i markytan (fyllning, postglacial lera, urberg, vatten), kontroll av vattenytor | Polygoner, EPSG:3006 | CC0 ([SGU:s licensvillkor](https://www.sgu.se/en/products/geological-data/about-sgus-geological-data/license-terms-for-sgus-geological-data/)) | Vid revidering | WMS GetFeatureInfo (GeoJSON) på `maps3.sgu.se/geoserver`, samplat i 60 m-rutnät |
| **SGU jorddjupsmodell** ([beskrivning](https://resource.sgu.se/dokument/produkter/jorddjupsmodell-beskrivning.pdf)) | Djup till berg, 0–115 m i området | Raster 10 m | CC0 | Vid revidering | WMS GetFeatureInfo, samplat var 50:e m (31×31 punkter). Celler utan värde (255, mest under vatten) fylls med avståndsviktad interpolation. |
| **SGU berggrundskarta 1:50 000** | Bergart (tonalit-granodiorit) | Polygoner, EPSG:3006 | CC0 | Vid revidering | WMS GetFeatureInfo |

## Väder (etapp 2), hämtas direkt i webbläsaren

| Källa | Används till | Format | Licens | Uppdatering | CORS |
|---|---|---|---|---|---|
| SMHI nederbördsradar, sammansatt bild för Sverige | Radarkarta 40 × 40 km runt staden. Regn eller snö över modellen, med intensitet från de radarpixlar som täcker området. | GeoTIFF, 2 × 2 km, SWEREF 99 TM. Värde × 0,4 − 30 = dBZ. Intensiteten är beräknad med Marshall–Palmer (Z = 200 R^1,6). | CC BY 4.0 | Var femte minut | `Access-Control-Allow-Origin: *` |
| SMHI meteorologiska observationer, station Göteborg A (71420) | Temperatur, vind, vindriktning och nederbörd senaste timmen | JSON, `latest-hour` | CC BY 4.0 | En gång per timme | Öppen |
| SMHI snödjup (parameter 8) | Snödjup vid stationer inom 40 km | JSON, `latest-day` | CC BY 4.0 | En gång per dygn (kl. 06) | Öppen |
| SMHI oceanografiska observationer, vattenstånd RH 2000 (parameter 13), station Göteborg Hisingsbron (33097), ägare Sjöfartsverket | Älvens yta på uppmätt nivå, etikett och kort, jämförelse för scenariot Högvatten | JSON, `latest-day`, värden i cm, kvalitetsflagga `O` (ogranskad) eller `G` (granskad) | CC BY 4.0 | Varje minut. Appen hämtar var femte minut | `Access-Control-Allow-Origin: *`. Verifierat 2026-12-09 |
| SMHI datavärdskap luftkvalitet (52North REST API), station Göteborg Femman, ägare Göteborgs Stad | Timvärden för NO₂ (serie 6453), PM10 (6204) och PM2,5 (6205), dygnsmedel | JSON, `/52North/api/timeseries/{id}/getData?timespan=…`, µg/m³ | SMHI:s villkor för öppna data, CC BY 4.0. Tjänstens eget licensfält är en platshållare (`special-licensing.lic`) | Varje timme, preliminära värden | Origin speglas (`Access-Control-Allow-Origin` = anropande origin). Verifierat 2026-12-09. Äldre serier för samma station (16, 14, 42 med flera) uppdateras inte längre. Tjänsten är långsam vid parallella anrop, så appen hämtar en serie i taget. Drottningtorgets serier slutade 2013. |

Ingen API-nyckel och ingen mellanserver behövs. Radarns pixlar är större än hela modellområdet. Regnet över modellen visar därför områdets intensitet och inte variationer inom staden. Med adressparametern `?radar=YYMMDDHHMM` (UTC) visas en arkiverad radarbild i stället för den senaste. Den märks då tydligt som arkiverad.

Scenariot **Högvatten** (reglage under Visning) är beräknat: ett vattenplan på vald nivå över hela området. Mark lägre än nivån (enligt höjdmodellen, utom älv och kanaler) räknas som översvämmad, och hus vars markhöjd ligger under nivån räknas. Skydd, pumpar och avrinning ingår inte. Nivån är ett val, inte en prognos.

## Trafik (etapp 3), hämtas via mellanserver

API-nycklarna ligger som hemligheter i en Cloudflare Worker (`proxy/worker.js`). Webbläsaren anropar bara workern och ser aldrig nycklarna.

| Källa | Används till | Format | Licens | Uppdatering | Status |
|---|---|---|---|---|---|
| Trafikverkets öppna API, `TrafficFlow` 1.4 | Uppmätt trafikflöde (fordon per timme och medelhastighet per körfält) vid 26 mätstationer i området, i lagret Trafikmätningar. Den närmaste mätningen visas också i panelen för Kungsportsplatsen. | JSON (`/v2/data.json`, POST med XML-fråga), WGS84 och SWEREF 99 TM | CC0 | Varje minut. Appen hämtar varannan minut. | Verifierat 2026-11-27. Trafikverket mäter bara på statliga vägar, i området E45 genom Götatunneln och längs älven. Det finns ingen mätning i Kungsportsplatsen. |
| Västtrafik Planera Resa v4 | Spårvagnar, bussar och färjor (Älvsnabben) i realtid (positioner; färjor i ett större område var 25:e sekund, med markör vid plattans kant för båtar utanför), avgångar vid hållplatser och Kungsportsplatsen | JSON, OAuth2 (client credentials) via proxyn | Västtrafiks användarvillkor (developer.vasttrafik.se), källa anges som Västtrafik | Positioner hämtas var tionde sekund, avgångar var minut | Verifierat 2026-11-27: `positions` (max 200 fordon per anrop), `locations/by-text` och `stop-areas/{gid}/departures` fungerar. Hållplatsens gid slås upp på namnet från OpenStreetMap. |
| Mapillary map features (via proxyn) | Vägmärken med läge, typ och riktning, igenkända automatiskt i gatubilder | JSON (Graph API v4), token i proxyn | CC BY-SA 4.0, källa anges som Mapillary. Symbolerna är svenska vägmärken från Wikimedia Commons (`public/signs/se/`, ritningar enligt vägmärkesförordningen, som allmän handling inte skyddas av upphovsrätt enligt 9 § upphovsrättslagen), symboler utan text från mapillary_sprite_source (MIT, `public/signs/`) och egna schematiska ritningar. Wikimedia begränsade nedladdningen (HTTP 429), så bara 25 svenska ritningar hämtades | Bilderna är från 2014–2026, de flesta från 2019. Svaret mellanlagras 6 timmar | Verifierat 2026-11-30: cirka 400 vägmärken i området (före 2026-12-09 kapades svaret vid 2 000 objekt; nu hämtas rutor på cirka 375 m, 8 × 8 för 3 km). Filtrering: observationer som senast setts före 2018 tas bort (vägarbetsskyltar före juni 2025), vägvisare tas bort eftersom ortnamnen inte kan läsas av, samma typ inom 8 m slås ihop, och skyltar som hamnar inne i en byggnad flyttas till närmaste fria punkt inom 12 m (annars tas de bort). Cirka 1 450 skyltar på 1 300 stolpar visas. Riktningen är kontrollerad mot enkelriktade gator: 27 av 35 skyltar är vända mot den mötande trafiken. Märks som Beräknad, eftersom läge och typ kommer från bildigenkänning. Kör `node scripts/fetch-sign-icons.mjs` för att hämta symboler till nya skylttyper. |

## Det som inte är öppna data

| Lager | Hur det visas | Märkning |
|---|---|---|
| Ledningar (VA, fjärrvärme, el, fiber) | Simulerade längs OSM:s gatunät med påhittade djup och sidoförskjutning | Simulerad |
| Tunnlarnas djup | Sträckningen i plan är OSM (verklig). Djupet är en schablon: 10 m för väg, 22 m för järnväg, med ramper vid mynningarna | Simulerad (hela lagret) |
| Fyllnadslagrets tjocklek | Schematiskt 3 m | Står i lagertexten och på etiketten |
| Kungsportsplatsen, korsningspanel | Fordon, spårvagnar och gående per timme enligt typiska dygnsprofiler. Spårvagnar: antal linjer i OSM × typisk turtäthet (6 per timme och riktning dagtid). Gående: högst 3 200 per timme. | Simulerad, med den närmaste verkliga mätningen från Trafikverket som jämförelse |
| Trafiksignaler, Kungsportsplatsen | Läge där bilar kör in mot korsningen (OSM saknar signaler där), fast program 64 s i två riktningar. | Simulerad |
| Besökare, Trädgårdsföreningen | Tid på dygnet, årstid och SMHI:s observerade temperatur och nederbörd. Toppvärde cirka 1 200 samtidigt (uppskattning). Gångarna kommer från OSM. | Simulerad (indata delvis mätt) |
| Biltrafik | Bilar på OSM:s gatunät. Antal enligt en schablonmässig dygnsprofil (rusningstrafik 900 fordon/h per riktning på huvudgator, 180 på lokalgator). | Simulerad |
| Ledningsdimensioner och djup | Schabloner per ledningstyp | Simulerad |
| Hus utan uppmätt tak | 118 hus saknar takkonturer i baskartan och höjd i OSM, och får 6 m. De ritas mörkare grå. | Simulerad i husets infopanel |

## Bearbetningssteg

- **Koordinater:** Göteborgs data ligger i EPSG:3007 (inte 3006 som handoveren antog). Modellen räknar i EPSG:3007 med origo mitt i området. OSM (WGS84) och SGU (EPSG:3006) räknas om med proj4.
- **Hushöjd:** För varje OSM-fotavtryck hämtas baskartans takkonturhörn som ligger inom eller högst 1 m från fotavtrycket. Takhöjden sätts till 85:e percentilen, eller 60:e för hus över 3 000 m² så att enstaka torn inte drar upp hela kvarteret. Markhöjden är 10:e percentilen av höjdmodellen längs fasaden. Om inga takpunkter hittas görs en toleransmatchning: först en sluten takkontur som täcker minst halva fotavtrycket, sedan minst två takpunkter inom 2,5 m (median). Därefter används OSM:s `height`, sedan `building:levels` × 3,2 m + 1 m. Saknas allt uppskattas höjden som medianen av minst fem uppmätta hus av samma typ och med 1/3–3 gånger ytan inom 150 m (annars 300 m); den märks som simulerad. Sist används schablonen 6 m. Resultat för 9 612 hus: 7 648 exakt matchade, 1 282 toleransmatchade, 228 från OSM, 361 från grannhus och 93 schablon. Toleransmatchade tak är rimliga mot våningsantalet i 80 % av fallen, mot 86 % för exakt matchade (se docs/acceptans.md).
- **Export:** `scripts/lib/export.mjs` skriver 3D Tiles 1.1 och CityJSON 2.0 vid varje databygge. 3D Tiles: varje ruta har en egen transform (ENU i rutans mitt, vridning med meridiankonvergensen, ellipsoidhöjd = RH 2000 + 35,77 m). Geoidhöjden kommer från Lantmäteriets SWEN17_RH2000 via PROJ (`se_lantmateriet_SWEN17_RH2000.tif`) och varierar under 0,1 m över området. CityJSON: EPSG:5846, skala 0,01 m, LOD 1.2. Båda valideras (`3d-tiles-validator` 0.6, `cjval` 0.10) och acceptanskontrollen jämför exporternas koordinater mot källan.
- **Takformer** (`scripts/lib/roofs.mjs`):
  - *Takdelar på olika höjd.* Baskartans slutna takkonturer (2 662 st i området) skär fotavtrycket i delar. Varje del får konturens uppmätta medianhöjd. Om konturer ligger i varandra vinner den minsta. Nivåer som skiljer mindre än 1,5 m slås ihop, och delar under 2 % av fotavtrycket räknas som brus. Det ger 127 hus med flera takhöjder, till exempel Nordstan, Centralhuset och Clarion Hotel Post.
  - *Lutande tak.* Hus med `roof:shape` i OSM ritas med motsvarande takform på en orienterad rektangel kring fotavtrycket: sadeltak, valmat, halvvalmat, mansard, pyramid och pulpet. Det gäller 33 hus. Takets höjd tas från `roof:height` eller `roof:levels` × 2,6 m. Saknas båda antas 35° taklutning, högst 8 m, och höjden märks som uppskattad.
  - *Takfärg* kommer från `roof:colour` eller `roof:material` i OSM, blandad med husens grundfärg så att den inte sticker ut.
  - Övriga tak visas platta. Öppna data om takens lutning saknas för resten av husen, se nedan.
- **Ytmodell för riktiga takformer, utredd 4 december 2026:**
  - Göteborgs Stads höjdmodell visar bara markytan.
  - Lantmäteriets *Ythöjdmodell från flygbilder* (STAC `dsm-cog`) har licensen "other" och kräver avtal.
  - Lantmäteriets *Laserdata Nedladdning, skog* (STAC `dsm-skoglig-copc`, punktmoln cirka 2 punkter/m², 2019–2020) är CC BY 4.0. Nedladdningen från `dl1.lantmateriet.se` kräver dock inloggning med ett konto på Geotorget och ger annars 401.
  - Med de punktmolnsrutor som täcker området uppladdade skulle takplan kunna anpassas för alla hus.
- **Vatten:** Rutor där höjdmodellen ligger under +0,45 m och som bildar sammanhängande ytor över cirka 1 000 m². De behålls bara om de överlappar SGU:s karterade vatten. Det tar bort Västlänkens byggrop vid Centralen, som är låg i höjdmodellen från 2022.
- **Bergyta:** markhöjd (utjämnad över 12 m) minus SGU:s jorddjup.

## Kommande etapper (inte verifierat än)

NVDB för trafikregler (hastighet, huvudled, gågator). Vägmärken kommer i dag från Mapillary och signaler från OpenStreetMap. Göteborgs Stads eget register över vägmärken är inte öppna data.

## Rutor och detaljnivå

För att modellen ska kunna växa till hela staden delas datan i rutor om 1 × 1 km (`public/data/tiles/`). Det som alltid laddas är marken (10 m rutnät), ett översiktsflygfoto (cirka 1,2 m per pixel), gatunamn, hållplatser, jordlager och en förenklad byggnad per hus: ett block med husets förenklade fotavtryck och höjd. När kameran kommer närmare än cirka 2 km laddas de närmaste rutorna (högst nio) med full detalj: takformer och fasader, gatuytor, kantsten, spår, träd, belysning, skyltar, simulerade ledningar och flygfoto med 0,5 m upplösning (1 m på telefon). Rutor långt från kameran släpps igen. Mapillary-skyltarna hämtas första gången kameran är nära nog för att visa dem.
