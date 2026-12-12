import { describe, expect, it } from "vitest";
import { alertLinks, allowedJobUrl } from "./email-alerts";

const message = (html: string, text = "") => ({ from: "alerts@example.com", subject: "Jobs", receivedAt: "2026-12-01T00:00:00.000Z", html, text });

describe("email alert links", () => {
  it("canonicalizes allow-listed job pages and rejects everything else", () => {
    expect(allowedJobUrl("https://uk.indeed.com/rc/clk?jk=abc123&from=ja&amp;tk=1")?.url).toBe("https://uk.indeed.com/viewjob?jk=abc123");
    expect(allowedJobUrl("https://www.indeed.com/rc/clk?from=ja")).toBeNull();
    expect(allowedJobUrl("https://boards.greenhouse.io/acme/jobs/123?gh_src=mail")?.url).toBe("https://boards.greenhouse.io/acme/jobs/123");
    expect(allowedJobUrl("https://click.linkedin.com/redirect?u=https%3A%2F%2Fexample.com")).toBeNull();
    expect(allowedJobUrl("https://linkedin.com.evil.example/jobs/view/1")).toBeNull();
    expect(allowedJobUrl("javascript:alert(1)")).toBeNull();
  });

  it("takes titles from anchors, skips generic labels and names the company from the board slug", () => {
    const links = alertLinks(message('<a href="https://jobs.lever.co/north-star/0f8c5f3e-5a7c-4f61-9d39-1b2c3d4e5f60">View job</a>'
      + '<a href="https://jobs.lever.co/north-star/0f8c5f3e-5a7c-4f61-9d39-1b2c3d4e5f60?lever-source=mail"><b>Backend &amp; Data Engineer</b></a>'
      + '<a href="https://www.linkedin.com/jobs/view/9">Apply now</a>'));
    expect(links).toEqual([expect.objectContaining({ title: "Backend & Data Engineer", company: "North Star",
      url: "https://jobs.lever.co/north-star/0f8c5f3e-5a7c-4f61-9d39-1b2c3d4e5f60", postedAt: "2026-12-01T00:00:00.000Z" })]);
    expect(links[0]!.externalId).toMatch(/^email-alerts:[0-9a-f]{32}$/);
  });

  it("reads plain-text alerts where the title precedes the link", () => {
    expect(alertLinks(message("", "Product Designer\nhttps://wellfound.com/jobs/4455-product-designer\n\nUnsubscribe: https://wellfound.com/settings"))
      .map(link => [link.title, link.url])).toEqual([["Product Designer", "https://wellfound.com/jobs/4455-product-designer"]]);
  });
});
