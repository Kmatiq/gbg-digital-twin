# Göteborg Digital Tvilling

En interaktiv 3D-modell av centrala Göteborg (5 × 5 km kring Nordstan och Kungsportsplatsen: från Majorna och Lindholmen i väster till Olskroken i öster, från Johanneberg och Liseberg i söder till Ringön och Backaplan på Hisingen) byggd på öppna data. Lagren går att dra isär, och man kan snitta genom staden ner till berget.

![Överblick](docs/skarmbild-oversikt.png)
![Snitt genom staden med höjdöverdrift](docs/skarmbild-snitt.png)

## Status: etapp 1, riktig stad

- 9 612 hus med riktiga fotavtryck. 8 930 av dem (93 %) har höjd beräknad ur baskartans uppmätta takkonturer minus höjdmodellen, 228 har höjd eller våningsantal i OpenStreetMap, 361 har en höjd uppskattad ur uppmätta grannhus (märkt simulerad) och 93 har schablonhöjd. Tryck på ett hus för att se dess siffror och källa.
- **Takformer:** 31 hus med flera takhöjder (till exempel Nordstan och Centralhuset) delas upp efter baskartans uppmätta takkonturer. 33 hus med taktyp i OpenStreetMap får sadeltak, valmat tak, mansardtak eller pyramidtak, och takfärg där den finns. Övriga tak är platta, eftersom öppna data om takens lutning saknas. Lantmäteriets laserdata (CC BY 4.0) kräver inloggning och kan ge riktiga takformer om filerna laddas upp.
- **Flygfoto** (Göteborgs Stads ortofoto 2021, CC0) på marken och på husens tak, så att gator, parker, vatten och takens färger är verkliga. 412 hus har fasadfärg eller fasadmaterial (till exempel tegel eller glas) från OpenStreetMap. Övriga hus har en ljus neutral färg, eftersom fasadfärger saknas i öppna data. Flygfotot visas med något förstärkta färger. `scripts/fetch-rasters.mjs` hämtar med `scripts/fetch-zip-range.py` bara de 36 kilometerrutor som behövs ur stadens paket på flera GB (höjdmodell och ortofoto), och `scripts/build-ortho.mjs` skriver ett översiktsfoto `public/data/ortho.jpg` (4096 × 4096 pixlar, cirka 1,2 m per pixel, 6,2 MB; 2048 pixlar och 1,7 MB för telefoner) och ett skarpt foto per ruta i `public/data/tiles/` (2048 pixlar per kilometer, 0,5 m per pixel, cirka 1,4 MB; 1024 pixlar för telefoner).
- Markyta från laserskannad höjdmodell (6 m rutnät), vatten, parker, 9 954 uppmätta träd.
- Gator, kantsten och spårvagnsspår i 3D, 1 845 belysningsstolpar, 300 trafiksignaler och skyltar.
- Jordlager och berg från SGU: över 100 m lera vid Centralen och berg i dagen vid Kronhuset.
- Tunnlar (Götatunneln, Västlänken) och ledningar visas men är **simulerade**, och märkta så.
- **Lagerväljare:** på dator en smal ikonlist till vänster som kan fällas ut med namn och märkning. På telefon ligger lagren bakom knappen **Lager**, så att staden får hela skärmen. Ett tryck sätter lagret i fokus och tonar ned övriga lager. Ögat döljer lagret.
- **Lagerskyltar** vid sidan av modellen när lagren är isärdragna. Skyltarna går också att trycka på.
- **Infokort** med fast plats: till höger på dator och ovanför lagerknappen på telefon. Kortet kan fällas ihop.
- **Visning:** dra isär lagren, snitt, överhöjning, "Visa endast öppna data", namn i modellen och kameravyer.
- **Tryck på allt:** hus, gator, hållplatser, bilar, ledningar, tunnlar, träd, skyltar, mark, vatten, jord och berg ger ett kort infokort. Varje värde har en prick för källa, och "Visa detaljer" visar exakta siffror och källtext.
- **Etiketter i tre zoomnivåer:** landmärken i överblick, gatunamn, torg och hållplatser på kvartersnivå, husnamn och adresser på nära håll.
- **Kollektivtrafik:** 19 hållplatser med spårvagns- och busslinjer (OSM).
- **Bilar och gående (simulerat):** bilar kör på det verkliga gatunätet med riktning och hastighetsgräns från OSM. Antalet följer en typisk dygnsprofil.
- **Trafiksignaler vid Kungsportsplatsen (simulerade):** OSM har inga signaler i korsningen och faserna är inte öppna data. Fyra signaler sitter där bilarna kör in mot korsningen, med ett fast program på 64 sekunder i två riktningar. Bilarna stannar och köar vid rött. Stolparna är orange som annat simulerat.
- **Besökare i Trädgårdsföreningen (simulerade):** antalet räknas fram ur tid på dygnet, årstid och SMHI:s verkliga temperatur och nederbörd, med högst cirka 1 200 samtidigt en fin sommareftermiddag. Besökarna går på parkens verkliga gångar från OSM, förbearbetade med `scripts/build-park.mjs` till `public/data/park.json`. Kameraförvalet Trädgårdsföreningen och inzoomning öppnar en panel med siffrorna och deras ursprung.

## Etapp 2, väder

- **Väderlagret** hämtar SMHI:s öppna data direkt i webbläsaren. Data uppdateras var femte minut.
- **Nederbördsradar:** en karta runt staden (40 × 40 km) och regn eller snö över modellen. Snö visas när temperaturen är 0,5 °C eller lägre.
- **Observationer:** temperatur, vind och nederbörd från SMHI:s station Göteborg A.
- **Snödjup** som stolpar vid mätstationerna i omgivningen.
- När lagret väljs zoomar kameran ut till regionen. Väljer man lagret igen återgår vyn till överblicken.
- `?radar=2611160600` visar en arkiverad radarbild, till exempel för demo en torr dag. Temperatur, vind och nederbörd hämtas då från samma tidpunkt, så att regn eller snö stämmer. Bilden märks som arkiverad.
- Regn ritas som fallande streck som lutar med vinden, snö som mjuka flingor.

## Guidad demo

Knappen **Visa demo** (på telefon **Demo**) spelar upp en genomgång i nio steg, som kan pausas och bläddras: staden, lagren isärdragna, snitt under gatorna, vad som är simulerat, läget Visa endast öppna data, kollektivtrafik i realtid, Kungsportsplatsen, Trädgårdsföreningen och datakällorna. En länk som slutar på `?demo` startar demon direkt. Pilarna och Esc styr demon på datorn.

Allt simulerat ritas streckat i 3D-modellen, med samma streckade märkning i gränssnittet. En teckenförklaring längst ned har knappen **Dölj simulerat**. Kort som blandar öppna och simulerade uppgifter visar hur många som är av varje slag.

## Grafik och styrning

Fordonen är enkla 3D-modeller med fönster. Husen har skuggor och tunna kanter. Vid Kungsportsplatsen går simulerade gående längs gatorna. Bilar och gående är orange i stället för streckade. Med musen vrider man genom att dra, flyttar med högerklick och scrollar för att zooma mot muspekaren. Dubbelklick flyger dit, och när pekaren är över något visas namn och märkning. Knapparna nere till höger zoomar, vrider norr uppåt och visar hela modellen. Kameran kan inte hamna under plattan eller flyttas bort från modellen.

## Tid på dygnet

Tidsfältet längst ned visar modellens tid. Som standard visas **Nu**. Med reglaget väljer man en annan tid under dagen, och med uppspelningsknappen går ett dygn på knappt 40 sekunder.

- **Solen** står där den står över Göteborg vid den tiden och det datumet (beräknad med astronomiska formler). Skuggorna följer den. Reglagets bakgrund visar när det är ljust. Efter solnedgången lyser ett mjukt ljus från söder, så att modellen syns lika bra på kvällen.
- **Simulerade värden** (biltrafik, gående, spårvagnar per timme vid Kungsportsplatsen) följer sina dygnsprofiler. Antalet bilar och gående i modellen ändras.
- **Realtidsdata** finns bara för just nu. Vid en annan tid döljs trafikmätningarna, radarn och fordonens positioner. Lagren märks "Visas vid Nu", och panelen för korsningen visar typiska värden märkta som simulerade.

## Datakällor i appen

Knappen **Datakällor** (på telefon under **Visning**) visar alla öppna datakällor. Tryck på en källa för att se vad den används till, licens och hämtning, och bläddra vidare med Föregående och Nästa. Listan finns i `src/sources.ts`.

## Etapp 3, trafik

- **Trafikmätningar i realtid** från Trafikverket: 26 mätstationer längs E45 och i Götatunneln visas som turkosa staplar med antalet fordon i ett eget lager, Trafikmätningar, som kan döljas. Klicka på en stapel för körriktningar, hastighet och mättid. Data uppdateras varannan minut.
- **Kungsportsplatsen:** en kameravy och en panel med fordon, spårvagnar och gående per timme. Panelen öppnas av sig själv när man zoomar in på korsningen. Det finns inga öppna mätningar av själva korsningen, så siffrorna är simulerade och märks så. Den närmaste verkliga mätningen visas som jämförelse.
- **Mellanserver:** `proxy/worker.js` (Cloudflare Worker) håller API-nycklarna. Se [proxy/README.md](proxy/README.md).
- **Vägmärken från Mapillary:** cirka 1 300 skyltstolpar i lagret Gator (gamla observationer och vägvisare bortfiltrerade, stolpar inne i hus flyttade ut), igenkända automatiskt i gatubilder. De står på stolpar i verklig storlek och vänds åt det håll de står. Skyltar på samma stolpe staplas, och dubbletter tas bort. Varningsmärken, väjningsplikt, stopp och parkeringsförbud använder de svenska officiella ritningarna. Huvudled, hastighet, parkering och tilläggstavlor ritas i svensk utformning. Text på skyltarna kan inte läsas av och visas inte. När man zoomar ut växer skyltarna upp till fem gånger och lutar bakåt så att de syns uppifrån. I överblicken döljs de. De märks Beräknad.
- **Västtrafik i realtid:** spårvagnar och bussar rör sig i lagret Kollektivtrafik (positioner var tionde sekund). Tryck på en hållplats för nästa avgångar. Vid Kungsportsplatsen visas verkliga avgångar per timme i stället för simulerade.

## Vatten, luft och båtar

- **Älvsnabben i realtid:** färjorna över älven visas i lagret Kollektivtrafik. Båtar utanför plattan får en etikett vid kanten med riktning och avstånd.
- **Vattenstånd i Göta älv:** mätt varje minut vid Hisingsbron (Sjöfartsverket via SMHI). Älvens yta ligger på den uppmätta nivån. Tryck på älven för kortet.
- **Högvatten, tänk om:** reglage under Visning, 0–4 m över RH 2000. Allt lägre än nivån visas under ett blått vattenplan, och kortet visar översvämmad yta och antal hus. Förenklat och märkt som beräknat.
- **Luftkvalitet vid Femman:** NO₂, PM10 och PM2,5 varje timme från Göteborgs Stads mätstation på Femmanhusets tak (via SMHI). Preliminära värden. Markör på taket.

- **Acceptanskontroll:** [docs/acceptans.md](docs/acceptans.md) genereras av `npm run data:accept` och misslyckas om ett krav inte uppfylls. Den mäter sju landmärken och ett stickprov på 250 hus över hela området mot baskartan (median 0,55 m, 90:e percentil 2,49 m), jämför höjder mot våningsantal och angivna höjder i OpenStreetMap, kontrollerar dataintegritet och att exporterna ligger rätt (under 0,1 m).
- **Röktest i webbläsare:** `.github/workflows/smoke.yml` bygger appen vid varje push till `main`, öppnar den i en headless Chromium och kontrollerar att sidan laddar utan fel, att detaljrutor laddas vid Kungsportsplatsen och att ett hus går att trycka på (`npm run test:smoke` lokalt). Testet körs separat och stoppar inte publiceringen.

## Export i standardformat

Husen exporteras vid varje databygge så att de kan användas i andra verktyg (till exempel Cesium, ArcGIS, QGIS eller FME):

- **3D Tiles 1.1** (OGC Community Standard): [`data/3dtiles/tileset.json`](https://kmatiq.github.io/gbg-digital-twin/data/3dtiles/tileset.json). 25 rutor, var och en med ett enkelt block (LOD1) och detaljerade hus med takformer (ersätter blocken på nära håll). Placeras på jordklotet med ellipsoidhöjd = RH 2000 + 35,77 m (geoidhöjd ur Lantmäteriets SWEN17_RH2000 mitt i området) och lokal meridiankonvergens per ruta. Avvikelse mot källkoordinaterna under 0,01 m. Validerad med `3d-tiles-validator` 0.6 (0 fel, 0 varningar) och kontrollerad i CesiumJS.
- **CityJSON 2.0** (OGC Community Standard, omvandlingsbar till CityGML 3.0 med `citygml-tools`): [`data/buildings.city.json`](https://kmatiq.github.io/gbg-digital-twin/data/buildings.city.json), 9,1 MB. Varje hus är en `Building` med LOD 1.2-solid i SWEREF 99 12 00 + RH 2000 (EPSG:5846, centimeterprecision), hus i flera separata delar får en `BuildingPart` per del. Attribut: höjd, höjdkälla, ursprung (`measured`/`derived`/`simulated`), OSM-id och byggnadstyp samt namn, adress, byggår och våningsantal där de finns. Validerad med `cjval` 0.10.
- Licens: geometrier från OpenStreetMap (ODbL 1.0), höjder från Göteborgs Stads baskarta och höjdmodell (CC0). Ange "© OpenStreetMaps bidragsgivare, Göteborgs Stad".

## Teknikval: Three.js i stället för CesiumJS

Handoveren föreslog CesiumJS. Jag valde Three.js med ett lokalt metriskt koordinatsystem (SWEREF 99 12 00):
- "Dra isär lager" och "Snitt" blir enkla: varje lager är en grupp som flyttas i höjdled, och snittet är ett klipp-plan. På en glob i Cesium skulle båda kräva omvägar.
- Plattan med jord och berg är en egen blockmodell. Någon globterräng eller underjordsvy behövs inte.
- Ingen Cesium ion-nyckel behövs.

### Rutor och detaljnivå

Datan är delad i rutor om 1 × 1 km så att området kan växa till hela staden utan att telefonen måste ladda allt:
- **Alltid laddat:** marken (10 m rutnät), ett översiktsfoto, gatunamn, hållplatser, jordlager och berg, och alla hus som enkla block med rätt fotavtryck och höjd (`buildings_lo.glb`, cirka 2 MB komprimerat).
- **Nära kameran:** de närmaste rutorna (högst nio) laddas med full detalj: takformer, fasader, gator, kantsten, träd, belysning, skyltar, simulerade ledningar och skarpt flygfoto (`tiles/{k}.glb`, `tiles/{k}.json`, `tiles/{k}.jpg`). Rutor långt bort släpps igen.
- Skuggorna följer kameran, så de är skarpa nära marken och täcker hela området utzoomat.

Att lägga till fler rutor kräver bara att `BBOX` i `scripts/lib/config.mjs` görs större och att data hämtas och byggs om. Om modellen senare ska omfatta hela kommunen eller använda 3D Tiles är Cesium värt att pröva igen.

## Kom igång

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # statisk sajt i dist/
```

Förprocessad data ligger i `public/data/`. Så här bygger du om den från källorna:

```bash
npm run data:fetch   # baskarta (~700 MB), OSM i rutor -> data-raw/
npm run data:rasters # höjdmodell och ortofoto: bara de km-rutor som behövs -> data-raw/
npm run data:sgu     # SGU via WMS
npm run data:build   # -> public/data/ (terrain.bin, scene.json, buildings_lo.glb, buildings.json, tiles/{k}.glb och .json, 3dtiles/, buildings.city.json)
npm run data:ortho   # flygfoto -> public/data/ortho.jpg, ortho_2k.jpg och tiles/{k}.jpg
npm run data:accept  # acceptanskontroll -> docs/acceptans.md
npm run test:smoke   # röktest mot vite preview (kräver playwright)
```

## Publicering

`.github/workflows/pages.yml` bygger och publicerar till GitHub Pages vid push till `main`. Det kräver en engångsinställning: Settings → Pages → Source: **GitHub Actions**.

## Datakällor och attribution

Detaljer, verifiering och bearbetning finns i [docs/datakallor.md](docs/datakallor.md).

- **Trafikverket**: trafikflöden (TrafficFlow), CC0. Källa: Trafikverket.
- **Västtrafik**: fordonspositioner och avgångar i realtid (Planera Resa v4), enligt Västtrafiks användarvillkor. Källa: Västtrafik.
- **Mapillary**: vägmärken igenkända i gatubilder, CC BY-SA 4.0. Källa: Mapillary. Skyltsymboler: svenska vägmärken enligt vägmärkesförordningen (Wikimedia Commons, allmän handling), i övrigt mapillary_sprite_source (MIT).
- **SMHI**: nederbördsradar, observationer, snödjup och vattenstånd (mätt av Sjöfartsverket), CC BY 4.0. Källa: SMHI.
- **Luftkvalitet**: Göteborgs Stads mätningar vid Femman via SMHI:s datavärdskap för luftkvalitet, CC BY 4.0. Källa: SMHI och Göteborgs Stad.
- **Göteborgs Stad**: baskarta, höjdmodell 2022 och ortofoto 2021, CC0. Källa: Göteborgs Stad, Stadsbyggnadsförvaltningen.
- **SGU**: jordartskarta 1:25 000, jorddjupsmodell, berggrundskarta 1:50 000, CC0. Källa: Sveriges geologiska undersökning.
- **OpenStreetMap**: © OpenStreetMaps bidragsgivare, ODbL 1.0. Härledda geometrier i `public/data/` omfattas av ODbL.

Koden är skriven för demo hos Stadsmiljöförvaltningen. `prototype/index.html` är den ursprungliga stiliserade konceptprototypen.
