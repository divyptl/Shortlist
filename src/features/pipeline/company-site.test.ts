import { describe, expect, it } from "vitest";
import { companySiteLink, onJobBoard, searchTitle } from "./company-site";

const listing = (over: Partial<{ url: string | null; company: string; title: string; location: string | null }> = {}) => ({
  url: "https://www.adzuna.in/land/ad/123", company: "Google", title: "Software Engineering Intern Summer 2027 Hyderabad", location: "Hyderabad, Telangana", ...over });

describe("company site link", () => {
  it("treats Adzuna and other job boards as boards, and company boards as the company's own", () => {
    for (const url of ["https://www.adzuna.in/land/ad/1", "https://www.adzuna.co.uk/jobs/land/ad/2", "https://remotive.com/remote-jobs/x", "https://in.linkedin.com/jobs/view/1",
      "https://www.naukri.com/job-listings-x-1", "https://remoteok.com/remote-jobs/1"]) expect(onJobBoard(url)).toBe(true);
    for (const url of ["https://job-boards.greenhouse.io/stripe/jobs/1", "https://jobs.lever.co/zoox/abc", "https://www.google.com/about/careers/applications/jobs/results/1",
      "https://adzuna.example.com/x", "not a url", null]) expect(onJobBoard(url)).toBe(false);
  });

  it("strips season, year, city and bracketed notes from the title", () => {
    expect(searchTitle("Software Engineering Intern Summer 2027 Hyderabad", "Hyderabad")).toBe("Software Engineering Intern");
    expect(searchTitle("Data Analyst Intern (Remote) - 2026", null)).toBe("Data Analyst Intern");
    expect(searchTitle("Backend Engineer, Payments", "Pune")).toBe("Backend Engineer, Payments");
    expect(searchTitle("2027", null)).toBe("2027");
  });

  it("opens a known company's careers search with the role and city", () => {
    const link = companySiteLink(listing())!;
    expect(link.label).toBe("Google careers");
    const url = new URL(link.href);
    expect(url.origin + url.pathname).toBe("https://www.google.com/about/careers/applications/jobs/results/");
    expect(url.searchParams.get("q")).toBe("Software Engineering Intern");
    expect(url.searchParams.get("location")).toBe("Hyderabad");
    // Only the exact company: "Apple Hospitality" is not Apple.
    expect(companySiteLink(listing({ company: "Apple Hospitality REIT" }))!.label).toBe("Find on company site");
    expect(companySiteLink(listing({ company: "Google LLC" }))!.label).toBe("Google LLC careers");
    const plainAmazon = new URL(companySiteLink(listing({ company: "Amazon" }))!.href);
    expect(plainAmazon.searchParams.get("base_query")).toBe("Software Engineering Intern");
    expect(plainAmazon.searchParams.has("loc_query")).toBe(false);
  });

  it("falls back to a web search for other companies, and offers nothing for direct or unnamed listings", () => {
    const link = companySiteLink(listing({ company: "Flipkart Internet Pvt Ltd", title: "SDE Intern", location: "Bengaluru, Karnataka" }))!;
    expect(link.label).toBe("Find on company site");
    expect(new URL(link.href).searchParams.get("q")).toBe("\"Flipkart Internet Pvt Ltd\" careers SDE Intern");
    expect(companySiteLink(listing({ url: "https://job-boards.greenhouse.io/stripe/jobs/1" }))).toBeNull();
    expect(companySiteLink(listing({ company: "Unknown company" }))).toBeNull();
    expect(companySiteLink(listing({ url: null }))).toBeNull();
  });
});
