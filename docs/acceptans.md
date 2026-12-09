# Acceptanskontroll

Genereras av `npm run data:accept` efter varje databygge. Kontrollen misslyckas (felkod 1) om något krav inte uppfylls.
Senast körd 2026-12-09. **Resultat: godkänd.**

## 1. Kända byggnader

Modellens fotavtryck kommer från OpenStreetMap. De jämförs mot Göteborgs Stads baskarta, en oberoende fotogrammetrisk inmätning (takkonturer och fasadlinjer). Längs varje fotavtrycks kant tas en punkt per meter, och avståndet till närmaste baskartelinje mäts. Krav: median under 1,0 m för varje byggnad.

| Byggnad | Mittpunkt (WGS84) | Median | 90:e percentil | Höjd i modellen | Höjdkälla |
|---|---|---|---|---|---|
| Centralstationen (Centralhuset) | 57.70925, 11.97285 | 0,34 m | 1,41 m | 21,2 m | Baskartan |
| Nordstan | 57.70859, 11.96936 | 0,35 m | 1,04 m | 31,9 m | Baskartan |
| Stora Teatern | 57.70261, 11.97072 | 0,31 m | 0,72 m | 14,1 m | Baskartan |
| Kronhuset | 57.70786, 11.96356 | 0,70 m | 1,28 m | 11,7 m | Baskartan |
| Palmhuset, Trädgårdsföreningen | 57.70555, 11.97582 | 0,81 m | 1,10 m | 4,0 m | Baskartan |
| Lilla Bommen (Läppstiftet) | 57.71334, 11.96749 | 0,17 m | 4,57 m | 71,2 m | Baskartan |
| Göteborgsoperan | 57.71066, 11.96317 | 0,01 m | 0,05 m | 15,5 m | Baskartan |

![OSM-fotavtryck (blått) över baskartans tak- och fasadlinjer (rött)](acceptans.png)

## 2. Stickprov över hela området

250 slumpvis valda byggnader (upp till tio per kilometerruta, 50–20 000 m², fast slumpfrö), samma mätning som ovan. 2 av dem saknar baskartelinjer inom 20 m (till exempel nybyggen) och räknas inte. Krav: median under 1,0 m och 90:e percentil under 3,0 m.

| Mått | Värde |
|---|---|
| Mätpunkter längs fasaderna | 29 142 |
| Median | 0,55 m |
| 90:e percentil | 2,49 m |
| Byggnader med medianavvikelse under 1 m | 71 % av 248 |

## 3. Höjder

Höjder ur baskartans takkonturer jämförs med oberoende uppgifter i OpenStreetMap. Exakt matchade tak har takpunkter inom 1 m från fotavtrycket; toleransmatchade har en takkontur som till största delen överlappar fotavtrycket eller takpunkter inom 2,5 m. Krav: minst 75 % rimliga (2,4–6,0 m per våning, tak inräknat) i varje grupp, och median under 3,0 m mot angiven höjd.

| Jämförelse | Antal | Resultat |
|---|---|---|
| Exakt matchade tak mot antal våningar | 1521 | 86 % rimliga, median 3,9 m per våning |
| Toleransmatchade tak mot antal våningar | 245 | 80 % rimliga, median 4,5 m per våning |
| Uppmätt höjd mot höjd angiven i OSM | 320 | median 1,2 m skillnad |

Höjdkällor för alla 9 612 byggnader: Baskartan 8 930, Uppskattad 361, OSM våningar 184, Schablon 93, OSM höjd 44.

## 4. Filer

- ✓ byggnader i scene.json (9612) = buildings.json (9612)
- ✓ alla 25 rutor har json
- ✓ alla rutor med byggnader har glb
- ✓ alla rutor har flygfoto i två storlekar
- ✓ markhöjder rimliga (−12,6 till 86,9 m)
- ✓ 3D Tiles: tileset.json och alla 50 filer finns
- ✓ 3D Tiles ligger rätt på jordklotet: största fel 0,01 m i plan och 0,04 m i höjd (mot PROJ, rutornas hörn)
- ✓ CityJSON har alla 9612 byggnader
- ✓ stickprovet har minst 100 byggnader (250)

## Kända begränsningar

- Läppstiftet får takkonturens höjd. Den kända höjden 86 m inkluderar toppen, som inte är en takkontur.
- Välvda tak och kupoler, till exempel Palmhusets glastak, blir för låga eftersom konturerna mest ligger vid takfoten.
- Hus utan uppgift i någon källa får en höjd uppskattad ur uppmätta hus av samma typ i närheten, eller en schablon. De visas i grått och är märkta som uppskattade.
