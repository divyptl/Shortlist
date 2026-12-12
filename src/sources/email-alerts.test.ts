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

  it("accepts Indian job boards' single-job pages and rejects their search and tracking pages", () => {
    expect(allowedJobUrl("https://internshala.com/internship/detail/data-analyst-internship-at-acme1796791149?utm_source=alert")?.url)
      .toBe("https://internshala.com/internship/detail/data-analyst-internship-at-acme1796791149");
    expect(allowedJobUrl("https://internshala.com/job/detail/fresher-analyst-job-in-pune-at-acme1796409067/")?.url)
      .toBe("https://internshala.com/job/detail/fresher-analyst-job-in-pune-at-acme1796409067");
    expect(allowedJobUrl("https://unstop.com/internships/hr-internship-gyansify-1858158?ref=mail")?.url).toBe("https://unstop.com/internships/hr-internship-gyansify-1858158");
    expect(allowedJobUrl("https://unstop.com/jobs/iot-engineer-sensorspine-pvt-ltd-1858552")?.url).toBe("https://unstop.com/jobs/iot-engineer-sensorspine-pvt-ltd-1858552");
    expect(allowedJobUrl("https://www.naukri.com/job-listings-product-manager-acme-bengaluru-3-to-7-years-300725506789?src=jobalert")?.url)
      .toBe("https://www.naukri.com/job-listings-product-manager-acme-bengaluru-3-to-7-years-300725506789");
    expect(allowedJobUrl("https://in.linkedin.com/comm/jobs/view/4242/?trk=eml")?.url).toBe("https://in.linkedin.com/jobs/view/4242");
    expect(allowedJobUrl("https://in.indeed.com/rc/clk?jk=9f1&from=ja")?.url).toBe("https://in.indeed.com/viewjob?jk=9f1");
    for (const rejected of ["https://internshala.com/internships/keywords-data-analyst/", "https://unstop.com/internship?oppstatus=open",
      "https://unstop.com/competitions/quiz-1858000", "https://www.naukri.com/product-manager-jobs", "https://www.naukri.com/mnjuser/inbox",
      "https://naukri.com.evil.example/job-listings-x-1"]) expect(allowedJobUrl(rejected)).toBeNull();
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
