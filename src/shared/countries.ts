// Assigned ISO 3166-1 alpha-2 codes from the IANA time zone database.
export const countryCodes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
const englishNames = new Intl.DisplayNames(["en"], { type: "region" });
export const countryOptions = countryCodes.map(code => ({ code, name: englishNames.of(code) ?? code }))
  .sort((a, b) => a.name.localeCompare(b.name, "en"));

const normalize = (value: string) => value.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f.]/g, "").trim();
const byName = new Map(countryOptions.map(({ code, name }) => [normalize(name), code]));
for (const [alias, code] of Object.entries({
  uk: "GB", usa: "US", "united states of america": "US", uae: "AE", "south korea": "KR",
  "czech republic": "CZ", turkey: "TR", "viet nam": "VN", "russian federation": "RU",
})) byName.set(alias, code);

export function structuredCountry(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return countryCodes.includes(code) ? code : byName.get(normalize(value)) ?? null;
}

export function locationCountry(location: string | null): string | null {
  if (!location) return null;
  const tokens = location.split(/\s*(?:[,;|/()]|\s+[-–—]\s+|\s+or\s+)\s*/i);
  const matches = new Set<string>();
  for (const token of tokens) {
    const name = normalize(token).replace(/^remote\s+(?:in\s+)?/, "");
    // Free-text two-letter abbreviations may also be state or province names.
    const code = byName.get(name) ?? (["us", "gb"].includes(name) ? name.toUpperCase() : null);
    if (code) matches.add(code);
  }
  return matches.size === 1 ? [...matches][0]! : null;
}
