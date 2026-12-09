// Guided demo: a short story through the model for a presenter or a first-time visitor.
// Each step sets the camera, explode, section cut, focused layer and the open-data-only mode.
import type { LayerKey } from './layers';

export type TourCam = 'over' | 'low' | 'cut' | 'live' | 'kp' | 'tf';
export interface TourStep {
  id: 'city' | 'layers' | 'under' | 'sim' | 'open' | 'live' | 'kp' | 'park' | 'sources';
  title: string;
  text: string;
  cam: TourCam;
  explode: number;          // 0–1
  cut: number;              // 0–1, 0 = no section
  focus: LayerKey | null;
  openOnly: boolean;
}

export const TOUR: TourStep[] = [
  {
    id: 'city', title: 'Centrala Göteborg på öppna data', cam: 'over', explode: 0, cut: 0, focus: null, openOnly: false,
    text: 'Ett område på 5 × 5 kilometer runt Nordstan och Kungsportsplatsen, från Majorna och Lindholmen till Olskroken, Liseberg och Hisingen. Utzoomat visas husen förenklat; zooma in så laddas tak, träd och skarpt flygfoto. Husen, gatorna och marken kommer från stadens egna öppna data och OpenStreetMap.'
  },
  {
    id: 'layers', title: 'Varje lager är en egen datamängd', cam: 'low', explode: 1, cut: 0, focus: null, openOnly: false,
    text: 'Byggnader, gator, mark, jord och berg kommer från olika förvaltningar och myndigheter. Eftersom de delar koordinatsystem kan de läggas i samma modell och dras isär.'
  },
  {
    id: 'under', title: 'Under gatorna', cam: 'cut', explode: 0.6, cut: 0.5, focus: null, openOnly: false,
    text: 'Snittet visar det som inte syns: lera som på sina ställen är över 100 meter djup, berget under och tunnlarna. Jord och berg kommer från SGU.'
  },
  {
    id: 'sim', title: 'Det som saknas simuleras, och märks', cam: 'low', explode: 0.7, cut: 0, focus: 'ledn', openOnly: false,
    text: 'Ledningarnas läge är inte öppna data. De är därför simulerade längs gatorna och ritas streckade, som allt annat simulerat i modellen.'
  },
  {
    id: 'open', title: 'Visa endast öppna data', cam: 'over', explode: 0.5, cut: 0, focus: null, openOnly: true,
    text: 'Med ett tryck döljs allt som är simulerat. Det som finns kvar är uppmätt eller beräknat ur öppna data.'
  },
  {
    id: 'live', title: 'Kollektivtrafiken just nu', cam: 'live', explode: 0, cut: 0, focus: 'kollektiv', openOnly: false,
    text: 'Spårvagnar och bussar visas där de är just nu. Positionerna kommer från Västtrafik och uppdateras var tionde sekund.'
  },
  {
    id: 'kp', title: 'Kungsportsplatsen', cam: 'kp', explode: 0, cut: 0, focus: null, openOnly: false,
    text: 'Här möts verklig och simulerad data. Avgångarna är verkliga. Biltrafiken, de gående och trafiksignalerna är simulerade, eftersom det inte finns öppna mätningar.'
  },
  {
    id: 'park', title: 'Trädgårdsföreningen', cam: 'tf', explode: 0, cut: 0, focus: null, openOnly: false,
    text: 'Antalet besökare är simulerat utifrån tid på dygnet, årstid och SMHI:s verkliga väder just nu. Besökarna går på parkens verkliga gångar. Med räknare vid entréerna kunde siffran bli uppmätt.'
  },
  {
    id: 'sources', title: 'Allt har ett ursprung', cam: 'over', explode: 0.5, cut: 0, focus: null, openOnly: false,
    text: 'Varje källa går att öppna med licens och uppdateringstid. Med stadens egna data, till exempel ledningar och trafiksignaler, kan de simulerade delarna ersättas med verkliga.'
  }
];
