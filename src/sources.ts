// All open data sources used by the model, shown in the "Datakällor" view (list, then one source at a time).
// Keep in sync with docs/datakallor.md.
import type { Provenance } from './layers';

export interface Source {
  name: string;
  owner: string;
  prov: Provenance;
  live: boolean;          // fetched by the browser while the page is open
  use: string;            // what it is used for
  layers: string;         // layer names in the interface
  fetch: string;          // how and when it is fetched
  licence: [string, string];
  url: string;            // the source itself
  more?: [string, string];
  note?: string;
  status?: string;        // live key for "senast hämtad"
}

const CC0: [string, string] = ['CC0, fri att använda', 'https://creativecommons.org/publicdomain/zero/1.0/deed.sv'];
const CCBY: [string, string] = ['CC BY 4.0, ange källan', 'https://creativecommons.org/licenses/by/4.0/deed.sv'];

export const SOURCES: Source[] = [
  {
    name: 'Baskartan', owner: 'Göteborgs Stad, Stadsbyggnadsförvaltningen', prov: 'measured', live: false,
    use: 'Uppmätta takhöjder, kantsten, spårvagnsspår, plattformar, 2 136 träd och belysningsstolpar.',
    layers: 'Byggnader, Gator, Mark och vatten', fetch: 'Nedladdad 25 november 2026 och förbearbetad till filer i appen. Baskartan uppdateras dagligen.',
    licence: CC0, url: 'https://opengeodata.goteborg.se/', more: ['Produktbeskrivning', 'https://opengeodata.goteborg.se/files/baskarta/baskarta_dwg_v2_sv.pdf']
  },
  {
    name: 'Höjdmodell 2022', owner: 'Göteborgs Stad, Stadsbyggnadsförvaltningen', prov: 'measured', live: false,
    use: 'Markytan i 0,5 meters upplösning, husens markhöjd och vattenytor. Husens höjd är takhöjd minus markhöjd.',
    layers: 'Mark och vatten, Byggnader', fetch: 'Laserskanning maj 2022. Nedladdad 25 november 2026 och förbearbetad.',
    licence: CC0, url: 'https://opengeodata.goteborg.se/', more: ['Produktbeskrivning', 'https://opengeodata.goteborg.se/files/hojdmodell/2022/hojdmodell_2022_sv.pdf']
  },
  {
    name: 'Ortofoto 2021', owner: 'Göteborgs Stad, Stadsbyggnadsförvaltningen', prov: 'measured', live: false,
    use: 'Flygfoto på marken och på husens tak, så att gator, parker, vatten och taken ser ut som i verkligheten.',
    layers: 'Mark och vatten, Byggnader', fetch: 'Fotograferat 2021 med 0,25 meters upplösning. Nedladdat 4 december 2026 och nedskalat till 0,5 meter.',
    licence: CC0, url: 'https://opengeodata.goteborg.se/', more: ['Produktbeskrivning', 'https://opengeodata.goteborg.se/files/ortofoto/2021/ortofoto_2021_sv.pdf'],
    note: 'Flygfotot är inte helt rätvinkligt: höga hus lutar något i bilden, så deras tak kan vara förskjutna några meter.'
  },
  {
    name: 'OpenStreetMap', owner: 'OpenStreetMaps bidragsgivare', prov: 'measured', live: false,
    use: 'Husens utbredning, namn, adresser och byggår. Gatunät med namn, hastighet och körriktning. Hållplatser och linjer, parker och torg, trafiksignaler, tunnlarnas sträckning och namnen i modellen.',
    layers: 'Byggnader, Gator, Kollektivtrafik, Mark och vatten, Tunnlar, Bilar och gående (gatunätet, parkens gångar)', fetch: 'Hämtad 25 november 2026 och förbearbetad. Kartan uppdateras löpande av frivilliga.',
    licence: ['ODbL, ange "© OpenStreetMaps bidragsgivare"', 'https://opendatacommons.org/licenses/odbl/'], url: 'https://www.openstreetmap.org/copyright'
  },
  {
    name: 'Jordartskartan', owner: 'SGU, Sveriges geologiska undersökning', prov: 'measured', live: false,
    use: 'Jordart i markytan, till exempel fyllning, lera och berg i dagen. Används också för att kontrollera vattenytorna.',
    layers: 'Jordlager', fetch: 'Hämtad 25 november 2026 i ett rutnät på 60 meter och förbearbetad.',
    licence: CC0, url: 'https://www.sgu.se/', more: ['SGU:s licensvillkor', 'https://www.sgu.se/en/products/geological-data/about-sgus-geological-data/license-terms-for-sgus-geological-data/']
  },
  {
    name: 'Jorddjupsmodellen', owner: 'SGU, Sveriges geologiska undersökning', prov: 'derived', live: false,
    use: 'Djup till berg, 0–115 meter i området. Bergytan räknas fram som markhöjd minus jorddjup.',
    layers: 'Jordlager, Berggrund', fetch: 'Hämtad 25 november 2026 var 50:e meter. Luckor, mest under vatten, fylls genom interpolation.',
    licence: CC0, url: 'https://www.sgu.se/', more: ['Beskrivning av modellen', 'https://resource.sgu.se/dokument/produkter/jorddjupsmodell-beskrivning.pdf']
  },
  {
    name: 'Berggrundskartan', owner: 'SGU, Sveriges geologiska undersökning', prov: 'measured', live: false,
    use: 'Bergart under staden (tonalit–granodiorit).', layers: 'Berggrund', fetch: 'Hämtad 25 november 2026.',
    licence: CC0, url: 'https://www.sgu.se/'
  },
  {
    name: 'Nederbördsradar', owner: 'SMHI', prov: 'measured', live: true, status: 'weather',
    use: 'Radarkarta runt staden och regn eller snö över modellen. Intensiteten räknas fram ur radarvärdet.',
    layers: 'Väder', fetch: 'Hämtas direkt i webbläsaren var femte minut. Ingen nyckel behövs.',
    licence: CCBY, url: 'https://opendata.smhi.se/'
  },
  {
    name: 'Väderobservationer', owner: 'SMHI', prov: 'measured', live: true, status: 'weather',
    use: 'Temperatur, vind och nederbörd från stationen Göteborg A. Avgör om det regnar eller snöar i modellen.',
    layers: 'Väder', fetch: 'Hämtas direkt i webbläsaren. Stationen rapporterar en gång i timmen.',
    licence: CCBY, url: 'https://opendata.smhi.se/'
  },
  {
    name: 'Snödjup', owner: 'SMHI', prov: 'measured', live: true, status: 'weather',
    use: 'Snödjup vid stationer inom 40 kilometer, visade som punkter.',
    layers: 'Väder', fetch: 'Hämtas direkt i webbläsaren. Mäts en gång per dygn.',
    licence: CCBY, url: 'https://opendata.smhi.se/'
  },
  {
    name: 'Trafikflöden', owner: 'Trafikverket', prov: 'measured', live: true, status: 'flow',
    use: 'Uppmätt antal fordon per timme och hastighet vid 26 mätstationer längs E45 och i Götatunneln. Visas som turkosa staplar med antalet fordon, och den närmaste mätningen visas vid Kungsportsplatsen.',
    layers: 'Trafikmätningar, panelen för Kungsportsplatsen', fetch: 'Hämtas varannan minut via appens mellanserver, som håller API-nyckeln. Trafikverket uppdaterar varje minut.',
    licence: CC0, url: 'https://www.trafikverket.se/e-tjanster/trafikverkets-oppna-api-for-trafikinformation/', more: ['Trafikverkets dataportal', 'https://data.trafikverket.se/'],
    note: 'Trafikverket mäter bara på statliga vägar. I stadens egna gator finns inga öppna mätningar.'
  },
  {
    name: 'Kollektivtrafik i realtid', owner: 'Västtrafik', prov: 'measured', live: true, status: 'transit',
    use: 'Spårvagnarnas, bussarnas och Älvsnabbens positioner, avgångar från hållplatserna och antalet avgångar vid Kungsportsplatsen.',
    layers: 'Kollektivtrafik, panelen för Kungsportsplatsen', fetch: 'Positioner hämtas var tionde sekund och avgångar varje minut, via mellanservern.',
    licence: ['Västtrafiks användarvillkor, ange källan', 'https://developer.vasttrafik.se/'], url: 'https://developer.vasttrafik.se/'
  },
  {
    name: 'Vattenstånd i Göta älv', owner: 'Sjöfartsverket, via SMHI', prov: 'measured', live: true,
    use: 'Vattenståndet vid Hisingsbron. Älvens yta i modellen ligger på den uppmätta nivån, och scenariot Högvatten jämförs med den.',
    layers: 'Mark och vatten', fetch: 'Minutvärden i höjdsystemet RH 2000, hämtas var femte minut direkt från SMHI.',
    licence: CCBY, url: 'https://www.smhi.se/data/oceanografi',
    note: 'De senaste värdena är ännu inte granskade. Scenariot Högvatten är förenklat: allt som ligger lägre än den valda nivån visas som vatten, utan skydd, pumpar eller avrinning.'
  },
  {
    name: 'Luftkvalitet vid Femman', owner: 'Göteborgs Stad, via SMHI:s datavärdskap för luftkvalitet', prov: 'measured', live: true,
    use: 'Timvärden för kvävedioxid (NO₂), PM10 och PM2,5 från mätstationen på Femmanhusets tak i Nordstan.',
    layers: 'Byggnader (markör på taket)', fetch: 'Hämtas var femtonde minut direkt från SMHI. Senaste dygnet används för dygnsmedel.',
    licence: CCBY, url: 'https://www.smhi.se/data/luftkvalitet/datavardskap-luftkvalitet',
    note: 'Värdena är preliminära och granskas i efterhand. Licensen följer SMHI:s villkor för öppna data (CC BY 4.0). Datavärdskapets eget gränssnitt anger ingen licens.'
  },
  {
    name: 'Vägmärken i gatubilder', owner: 'Mapillary', prov: 'derived', live: true, status: 'signs',
    use: 'Drygt 2 000 vägmärken med läge, typ och riktning. De har känts igen automatiskt i gatubilder som tagits av privatpersoner och företag, de flesta 2019.',
    layers: 'Gator', fetch: 'Hämtas när sidan öppnas, via mellanservern. Svaret sparas i sex timmar.',
    licence: ['CC BY-SA 4.0, ange källan', 'https://creativecommons.org/licenses/by-sa/4.0/deed.sv'], url: 'https://www.mapillary.com/',
    note: 'Märks Beräknad, eftersom läge och typ kommer från bildigenkänning. Göteborgs Stad har ett eget register över alla vägmärken, men det är inte öppna data.'
  },
  {
    name: 'Skyltsymboler', owner: 'Vägmärkesförordningen via Wikimedia Commons, Mapillary', prov: 'measured', live: false,
    use: 'Bilderna på vägmärkena: svenska officiella ritningar där de finns, annars symboler utan text eller egna schematiska ritningar.',
    layers: 'Gator', fetch: 'Nedladdade 30 november 2026 och lagrade i appen.',
    licence: ['Allmän handling (svenska märken), MIT (övriga symboler)', 'https://commons.wikimedia.org/wiki/File:Sweden_road_sign_B1.svg'], url: 'https://commons.wikimedia.org/wiki/File:Sweden_road_sign_B1.svg',
    more: ['Mapillarys symbolbibliotek', 'https://github.com/mapillary/mapillary_sprite_source']
  }
];

// What is not open data and therefore simulated (shown last in the list, not clickable).
export const SIMULATED: [string, string][] = [
  ['Ledningar', 'VA, fjärrvärme, el och fiber. Läge och djup är inte öppna data, så de är simulerade längs gatorna.'],
  ['Tunnlarnas djup', 'Sträckningen är verklig (OpenStreetMap), djupet är uppskattat.'],
  ['Biltrafik', 'Bilarna och trafikmängderna på stadens gator följer en typisk dygnsprofil.'],
  ['Kungsportsplatsen', 'Fordon och gående genom korsningen. Spårvagnar och bussar är verkliga avgångar.'],
  ['Trädgårdsföreningen', 'Antalet besökare, från tid på dygnet, årstid och SMHI:s verkliga väder.']
];
