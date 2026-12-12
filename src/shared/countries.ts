// Assigned ISO 3166-1 alpha-2 codes from the IANA time zone database.
export const countryCodes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
// English names are fixed here rather than taken from Intl.DisplayNames: Node and browsers ship different ICU data
// (for example "Hong Kong SAR China" against "Hong Kong"), and the server-rendered country list must match the browser's.
const englishNames: Record<string, string> = {
  AD:"Andorra", AE:"United Arab Emirates", AF:"Afghanistan", AG:"Antigua & Barbuda", AI:"Anguilla", AL:"Albania", AM:"Armenia",
  AO:"Angola", AQ:"Antarctica", AR:"Argentina", AS:"American Samoa", AT:"Austria", AU:"Australia", AW:"Aruba", AX:"Åland Islands",
  AZ:"Azerbaijan", BA:"Bosnia & Herzegovina", BB:"Barbados", BD:"Bangladesh", BE:"Belgium", BF:"Burkina Faso", BG:"Bulgaria",
  BH:"Bahrain", BI:"Burundi", BJ:"Benin", BL:"St. Barthélemy", BM:"Bermuda", BN:"Brunei", BO:"Bolivia", BQ:"Caribbean Netherlands",
  BR:"Brazil", BS:"Bahamas", BT:"Bhutan", BV:"Bouvet Island", BW:"Botswana", BY:"Belarus", BZ:"Belize", CA:"Canada",
  CC:"Cocos (Keeling) Islands", CD:"Congo - Kinshasa", CF:"Central African Republic", CG:"Congo - Brazzaville", CH:"Switzerland",
  CI:"Côte d’Ivoire", CK:"Cook Islands", CL:"Chile", CM:"Cameroon", CN:"China", CO:"Colombia", CR:"Costa Rica", CU:"Cuba",
  CV:"Cape Verde", CW:"Curaçao", CX:"Christmas Island", CY:"Cyprus", CZ:"Czechia", DE:"Germany", DJ:"Djibouti", DK:"Denmark",
  DM:"Dominica", DO:"Dominican Republic", DZ:"Algeria", EC:"Ecuador", EE:"Estonia", EG:"Egypt", EH:"Western Sahara", ER:"Eritrea",
  ES:"Spain", ET:"Ethiopia", FI:"Finland", FJ:"Fiji", FK:"Falkland Islands", FM:"Micronesia", FO:"Faroe Islands", FR:"France",
  GA:"Gabon", GB:"United Kingdom", GD:"Grenada", GE:"Georgia", GF:"French Guiana", GG:"Guernsey", GH:"Ghana", GI:"Gibraltar",
  GL:"Greenland", GM:"Gambia", GN:"Guinea", GP:"Guadeloupe", GQ:"Equatorial Guinea", GR:"Greece",
  GS:"South Georgia & South Sandwich Islands", GT:"Guatemala", GU:"Guam", GW:"Guinea-Bissau", GY:"Guyana", HK:"Hong Kong",
  HM:"Heard & McDonald Islands", HN:"Honduras", HR:"Croatia", HT:"Haiti", HU:"Hungary", ID:"Indonesia", IE:"Ireland", IL:"Israel",
  IM:"Isle of Man", IN:"India", IO:"British Indian Ocean Territory", IQ:"Iraq", IR:"Iran", IS:"Iceland", IT:"Italy", JE:"Jersey",
  JM:"Jamaica", JO:"Jordan", JP:"Japan", KE:"Kenya", KG:"Kyrgyzstan", KH:"Cambodia", KI:"Kiribati", KM:"Comoros",
  KN:"St. Kitts & Nevis", KP:"North Korea", KR:"South Korea", KW:"Kuwait", KY:"Cayman Islands", KZ:"Kazakhstan", LA:"Laos",
  LB:"Lebanon", LC:"St. Lucia", LI:"Liechtenstein", LK:"Sri Lanka", LR:"Liberia", LS:"Lesotho", LT:"Lithuania", LU:"Luxembourg",
  LV:"Latvia", LY:"Libya", MA:"Morocco", MC:"Monaco", MD:"Moldova", ME:"Montenegro", MF:"St. Martin", MG:"Madagascar",
  MH:"Marshall Islands", MK:"North Macedonia", ML:"Mali", MM:"Myanmar (Burma)", MN:"Mongolia", MO:"Macao",
  MP:"Northern Mariana Islands", MQ:"Martinique", MR:"Mauritania", MS:"Montserrat", MT:"Malta", MU:"Mauritius", MV:"Maldives",
  MW:"Malawi", MX:"Mexico", MY:"Malaysia", MZ:"Mozambique", NA:"Namibia", NC:"New Caledonia", NE:"Niger", NF:"Norfolk Island",
  NG:"Nigeria", NI:"Nicaragua", NL:"Netherlands", NO:"Norway", NP:"Nepal", NR:"Nauru", NU:"Niue", NZ:"New Zealand", OM:"Oman",
  PA:"Panama", PE:"Peru", PF:"French Polynesia", PG:"Papua New Guinea", PH:"Philippines", PK:"Pakistan", PL:"Poland",
  PM:"St. Pierre & Miquelon", PN:"Pitcairn Islands", PR:"Puerto Rico", PS:"Palestine", PT:"Portugal", PW:"Palau", PY:"Paraguay",
  QA:"Qatar", RE:"Réunion", RO:"Romania", RS:"Serbia", RU:"Russia", RW:"Rwanda", SA:"Saudi Arabia", SB:"Solomon Islands",
  SC:"Seychelles", SD:"Sudan", SE:"Sweden", SG:"Singapore", SH:"St. Helena", SI:"Slovenia", SJ:"Svalbard & Jan Mayen",
  SK:"Slovakia", SL:"Sierra Leone", SM:"San Marino", SN:"Senegal", SO:"Somalia", SR:"Suriname", SS:"South Sudan",
  ST:"São Tomé & Príncipe", SV:"El Salvador", SX:"Sint Maarten", SY:"Syria", SZ:"Eswatini", TC:"Turks & Caicos Islands", TD:"Chad",
  TF:"French Southern Territories", TG:"Togo", TH:"Thailand", TJ:"Tajikistan", TK:"Tokelau", TL:"Timor-Leste", TM:"Turkmenistan",
  TN:"Tunisia", TO:"Tonga", TR:"Türkiye", TT:"Trinidad & Tobago", TV:"Tuvalu", TW:"Taiwan", TZ:"Tanzania", UA:"Ukraine",
  UG:"Uganda", UM:"U.S. Outlying Islands", US:"United States", UY:"Uruguay", UZ:"Uzbekistan", VA:"Vatican City",
  VC:"St. Vincent & Grenadines", VE:"Venezuela", VG:"British Virgin Islands", VI:"U.S. Virgin Islands", VN:"Vietnam", VU:"Vanuatu",
  WF:"Wallis & Futuna", WS:"Samoa", YE:"Yemen", YT:"Mayotte", ZA:"South Africa", ZM:"Zambia", ZW:"Zimbabwe",
};
const normalize = (value: string) => value.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f.]/g, "").trim();
// Plain code-point order on accent-free names, so every runtime sorts identically ("Åland" files under A).
const sortKey = (name: string) => normalize(name).replace(/[^a-z0-9 ]/g, "");
export const countryOptions = countryCodes.map(code => ({ code, name: englishNames[code] ?? code }))
  .sort((a, b) => sortKey(a.name) < sortKey(b.name) ? -1 : sortKey(a.name) > sortKey(b.name) ? 1 : a.code < b.code ? -1 : 1);
const byName = new Map(countryOptions.map(({ code, name }) => [normalize(name), code]));
for (const [alias, code] of Object.entries({
  uk: "GB", usa: "US", "united states of america": "US", uae: "AE", "south korea": "KR",
  "czech republic": "CZ", turkey: "TR", "viet nam": "VN", "russian federation": "RU",
  "hong kong sar china": "HK", "macao sar china": "MO", macau: "MO", "palestinian territories": "PS",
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
