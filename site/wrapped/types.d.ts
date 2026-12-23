// The shapes Wrapped works with. Checked by `npm run check` in tools/ (TypeScript, strict).
export type Pt = [number, number];                  // [lng, lat]

/** A ride's route, prepared once by the map (core.js). */
export interface Geom { n: number; coords: Pt[]; xy: Float32Array; cum: Float32Array; midX: number; x0: number; x1: number; y0: number; y1: number }

export interface Ride {
    polyline?: string;
    _id: number; _g?: Geom | null; _t?: number; _ts?: number;
    cents?: number | null; start_ms?: number; duration_ms?: number; distance_miles?: number;
    start_station?: string; end_station?: string; bike_number?: string;
    origin_lng?: number | string; origin_lat?: number | string; dest_lng?: number | string; dest_lat?: number | string;
}
/** A ride that has a route. */
export type Routed = Ride & { _g: Geom };

export interface Theme { id: string; name: string; bg: string; ink: string; accent?: string; line?: string; land?: string; water?: string; road?: string }
export interface Palette { bg: string; white: string; soft: string; faint: string; line: string; dim: string; track: string; clear: string; mapBg: string; key: string; word: string }

/** Totals for one set of rides. */
export interface Tally {
    rides: number; spentCents: number | null; miles: number; hours: number; longest: Ride | null; byMonth: number[];
    topStations: [string, number][]; bike: string | null; bikeRides: number;
    monthKey: string; months: Map<string, number>; days: Map<string, number>;
    years: [string, number][]; first?: number; last?: number;
}
export interface DayStats { n: number; total: number; done: boolean; streak: number }
export interface Fun { avgTime: string; intoManhattan: number; late: string | null }
export interface Weather { coldest: number; hottest: number; coldDay: string; hotDay: string }
/** Which part of a slide's map picture is on screen, and which map it is. */
export interface Rect { x: number; y: number; w: number; h: number }
export interface Cam { group: string; rect: Rect }
export type Boro = 'manhattan' | 'brooklyn' | 'queens' | 'bronx' | 'other';

/** Everything the slides read: the Wrapped year, with all time and last year alongside. */
export interface Stats extends Tally {
    year: string; prevYear: string; list: Ride[]; all: Tally & { distinct: number }; prev: Tally;
    boro: Partial<Record<Boro, number>>; distinct: number; daysOut: DayStats | null; fun: Fun;
    cmp?: { roads?: { name: string; rides: number }[] };
}

declare global {
    const RM: { revision: number; rides: Ride[]; drawable: Routed[]; map: any };
    const maplibregl: any;
    const BIKE_LOADER: string;
    interface Window { Wrapped: unknown }
}
