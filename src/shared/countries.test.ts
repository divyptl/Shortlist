import { expect, it } from "vitest";
import { Country, ListingInput, Profile } from "../contracts/types";
import { defaultPreferences } from "./preferences";
import { timezoneCountry } from "./timezone-country";
import { countryCodes, countryOptions, locationCountries, locationCountry, structuredCountry } from "./countries";
import { scoreListing } from "../sources";

it("validates assigned country codes and recognizes geographic time zone aliases", () => {
  expect(Country.safeParse("ZZ").success).toBe(false);
  expect(Country.safeParse("IN").success).toBe(true);
  expect(timezoneCountry("Asia/Calcutta")).toBe("IN");
  expect(timezoneCountry("Europe/Paris")).toBe("FR");
  expect(timezoneCountry("UTC")).toBeNull();
});

it("derives one country from explicit locations and preserves ambiguity", () => {
  expect(structuredCountry("in")).toBe("IN");
  expect(locationCountry("Bengaluru, India")).toBe("IN");
  expect(locationCountry("Remote - United States")).toBe("US");
  expect(locationCountry("San Francisco, CA")).toBe("US");
  expect(locationCountry("Canada or United States")).toBeNull();
});

it("places states, provinces, cities and country codes", () => {
  const places: Array<[string, string[]]> = [["San Mateo, CA United States", ["US"]], ["New York, NY; Seattle, WA", ["US"]], ["Toronto, ON, CA", ["CA"]],
    ["Zurich, CH", ["CH"]], ["Dublin, IE", ["IE"]], ["London, Ontario", ["CA"]], ["Paris, TX", ["US"]], ["Atlanta, Georgia", ["US"]], ["Tbilisi, Georgia", ["GE"]],
    ["Georgia, United States", ["US"]], ["Pune, IN", ["IN"]], ["Berlin, DE", ["DE"]], ["Hybrid in Bangalore", ["IN"]], ["Bosnia and Herzegovina", ["BA"]],
    ["Aarhus, Denmark; Amsterdam, Netherlands", ["DK", "NL"]], ["Gary, IN", []], ["In-Office", []], ["Remote", []]];
  for (const [location, codes] of places) expect(locationCountries(location), location).toEqual(codes);
});

it("uses the existing location weight with half credit, conflict cap and remote allowance", () => {
  const base = Profile.parse({ id: "00000000-0000-4000-8000-000000000001", createdAt: "2026-01-01T00:00:00.000Z",
    name: "Internships", opportunities: ["internship"], roles: ["Intern"], keywords: [], locations: [], remoteOnly: false,
    experience: [], companies: [], minimumPay: null, preferences: defaultPreferences("UTC") });
  const listing = ListingInput.parse({ title: "Intern", company: "Acme", opportunity: "internship", location: null,
    remote: null, description: "", experience: null, pay: null, url: null, postedAt: null });
  expect(base.countries).toEqual([]);
  expect(listing.country).toBeNull();
  const profile = { ...base, countries: ["IN", "CA"] };
  expect(scoreListing(profile, { ...listing, country: "CA" }).score).toBe(100);
  expect(scoreListing(profile, listing)).toMatchObject({ score: 88, reasons: expect.arrayContaining(["country: unknown; half credit"]) });
  expect(scoreListing(profile, { ...listing, country: "DE" }).score).toBe(49);
  expect(scoreListing({ ...profile, remoteOnly: true }, { ...listing, country: "DE", remote: true }).score).toBe(100);
  // Without roles, keywords or skills, type and place alone stop short of a full match.
  expect(scoreListing({ ...profile, roles: [] }, { ...listing, country: "CA" })).toMatchObject({ score: 89,
    reasons: expect.arrayContaining(["role: not set; add roles or skills for sharper matches; score capped at 89"]) });
});

it("names every country from a fixed table so server and browser render the same list", () => {
  expect(countryOptions).toHaveLength(countryCodes.length);
  expect(countryOptions.every(({ code, name }) => name !== code)).toBe(true);
  const name = (code: string) => countryOptions.find(option => option.code === code)?.name;
  // These differ between Node's and Chrome's ICU data, which caused the onboarding hydration error.
  expect([name("HK"), name("MO"), name("PS")]).toEqual(["Hong Kong", "Macao", "Palestine"]);
  const order = countryOptions.map(option => option.code);
  expect(order.indexOf("AX")).toBeLessThan(order.indexOf("AL"));
  expect(order.slice(0, 3)).toEqual(["AF", "AX", "AL"]);
  expect(structuredCountry("Hong Kong SAR China")).toBe("HK");
  expect(locationCountry("Remote, Palestinian Territories")).toBe("PS");
});
