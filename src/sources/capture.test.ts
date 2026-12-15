import { describe, expect, it } from "vitest";
import { captureListing } from "./capture";

describe("captured pages", () => {
  it("maps a schema.org JobPosting nested in @graph", () => {
    const listing = captureListing({ url: "https://builtin.com/job/data-engineer/123", title: "Data Engineer | Built In", jobPosting: [{ "@context": "https://schema.org", "@graph": [
      { "@type": "Organization", name: "Ignored" },
      { "@type": "JobPosting", title: "Data Engineer", hiringOrganization: { "@type": "Organization", name: "Acme" }, datePosted: "2026-12-02",
        employmentType: ["FULL_TIME"], jobLocationType: "TELECOMMUTE", description: "<p>Build pipelines in <b>Python</b> and Airflow.</p>",
        jobLocation: { "@type": "Place", address: { addressLocality: "Austin", addressRegion: "TX", addressCountry: "US" } },
        baseSalary: { "@type": "MonetaryAmount", currency: "USD", value: { "@type": "QuantitativeValue", minValue: 120000, maxValue: 140000, unitText: "YEAR" } } },
    ] }] });
    expect(listing).toMatchObject({ title: "Data Engineer", company: "Acme", location: "Austin, TX, US", country: "US", remote: true, opportunity: "full-time",
      pay: { amount: 130000, currency: "USD", period: "year" }, postedAt: "2026-12-02T00:00:00.000Z", description: "Build pipelines in Python and Airflow." });
    expect(listing.requirements).toEqual(expect.arrayContaining(["Python", "Airflow"]));
  });

  it("reads an internship title over full-time hours", () => {
    const capture = (title: string) => captureListing({ url: "https://example.com/1", title, jobPosting: [{ "@type": "JobPosting", title, employmentType: "FULL_TIME" }] }).opportunity;
    expect([capture("SDE Intern"), capture("Data Engineer")]).toEqual(["internship", "full-time"]);
  });

  it("falls back to the page title without structured data", () => {
    expect(captureListing({ url: "https://wellfound.com/jobs/1", title: "Growth Intern at Nimbus | Wellfound" }))
      .toMatchObject({ title: "Growth Intern", company: "Nimbus", url: "https://wellfound.com/jobs/1", description: "" });
    expect(captureListing({ url: "https://example.org/careers/7", title: "" })).toMatchObject({ title: "example.org", company: "Company not listed" });
  });
});
