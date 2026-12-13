import { describe, expect, it } from "vitest";
import { companiesMatch, companyKey } from "./company-key";

describe("companyKey", () => {
  it.each([
    ["Amazon.com, Inc.", "amazon com"],
    ["Swiggy Pvt. Ltd.", "swiggy"],
    ["Swiggy Private Limited", "swiggy"],
    ["swiggy", "swiggy"],
    ["Tata Consultancy Services Limited", "tata consultancy services"],
    ["Procter & Gamble", "procter and gamble"],
    ["Procter and Gamble Co.", "procter and gamble"],
    ["  Google   LLC ", "google"],
    ["Google Cloud", "google cloud"],
    ["Société Générale S.A.", "société générale"],
    ["Siemens AG", "siemens"],
    ["Booking.com B.V.", "booking com"],
    ["J.P. Morgan Chase & Co.", "jp morgan chase"],
    ["Johnson and Johnson", "johnson and johnson"],
    ["Marks and", "marks and"],
    ["McDonald's Corporation", "mcdonalds"],
    ["McDonald’s", "mcdonalds"],
    ["ＡＣＭＥ　Ｉｎｃ", "acme"],
    ["Ｓｗｉｇｇｙ", "swiggy"],
    ["インフォシス株式会社", "インフォシス株式会社"],
    ["इन्फोसिस लिमिटेड", "इन्फोसिस लिमिटेड"],
    ["3M Company", "3m"],
    ["Acme Corp Inc", "acme"],
    ["Deloitte & Touche LLP", "deloitte and touche"],
    ["Deloitte & Touche", "deloitte and touche"],
    ["Blackstone Partners L.P.", "blackstone partners"],
    ["Blackstone Partners LP", "blackstone partners"],
    ["Philips N.V.", "philips"],
    ["Ferrari S.p.A.", "ferrari"],
    ["Ferrari SpA", "ferrari"],
    ["Atlassian Pty Ltd", "atlassian"],
    ["SAP SE", "sap"],
    ["Ericsson AB", "ericsson"],
    ["Nokia Oy", "nokia"],
    ["Luxottica S.r.l.", "luxottica"],
    ["Capgemini SAS", "capgemini"],
    ["SAS Institute", "sas institute"],
    ["SE", "se"],
    ["S.E.", "se"],
    ["AB", "ab"],
    ["Co", "co"],
    ["Inc.", "inc"],
    ["Company Inc", "company"],
    ["!!!", "!!!"],
    ["", ""],
    ["   ", ""],
  ])("%s -> %s", (name, key) => expect(companyKey(name)).toBe(key));
  it("never empties a non-blank name and is idempotent", () => {
    for (const name of ["Co", "Ltd.", "SE", "Oy", "LLP", "S.p.A.", "-", "Amazon.com, Inc.", "Procter & Gamble", "Société Générale S.A."]) {
      const key = companyKey(name);
      expect(key).not.toBe("");
      expect(companyKey(key)).toBe(key);
    }
  });
  it("keeps suffix words that are not trailing", () => {
    expect(companyKey("Limited Brands")).toBe("limited brands");
    expect(companyKey("The Co-operative Bank")).toBe("the co operative bank");
  });
});

describe("companiesMatch", () => {
  it("compares keys exactly, by a whole-word prefix, or not at all", () => {
    expect(companiesMatch("google", "google")).toBe("exact");
    expect(companiesMatch("google", "google cloud")).toBe("prefix");
    expect(companiesMatch("google cloud", "google")).toBe("prefix");
    expect(companiesMatch("amazon", companyKey("Amazon.com, Inc."))).toBe("prefix");
    expect(companiesMatch("goo", "google")).toBe("none");
    expect(companiesMatch("meta", "metabase")).toBe("none");
    expect(companiesMatch("google cloud", "google ads")).toBe("none");
    expect(companiesMatch("", "google")).toBe("none");
    expect(companiesMatch("", "")).toBe("none");
  });
});
