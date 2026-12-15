const euro = new Set("AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" "));
const currencies: Record<string, string> = { IN: "INR", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", SG: "SGD", JP: "JPY", KR: "KRW", CN: "CNY", HK: "HKD", TW: "TWD", CH: "CHF",
  SE: "SEK", NO: "NOK", DK: "DKK", PL: "PLN", CZ: "CZK", HU: "HUF", RO: "RON", TR: "TRY", IL: "ILS", AE: "AED", SA: "SAR", BR: "BRL", MX: "MXN", ZA: "ZAR",
  ID: "IDR", MY: "MYR", PH: "PHP", TH: "THB", VN: "VND", PK: "PKR", BD: "BDT", LK: "LKR", NP: "NPR", NG: "NGN", KE: "KES", EG: "EGP" };

/** The currency pay is usually quoted in for a country, as a starting value the person can change; USD where unlisted. */
export const countryCurrency = (country: string) => euro.has(country) ? "EUR" : currencies[country] ?? "USD";
