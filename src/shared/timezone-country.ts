import zones from "./timezone-countries.json";

// zone.tab assigns a home country to each geographic zone. UTC and fixed offsets have no home country.
export function timezoneCountry(zone: string): string | null {
  return Object.hasOwn(zones, zone) ? zones[zone as keyof typeof zones] : null;
}
