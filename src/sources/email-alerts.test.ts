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

  it("accepts big-company career sites, merges link forms of one job and names the company", () => {
    const cases: Array<[string, string]> = [
      ["https://www.amazon.jobs/en/jobs/3019817/software-development-engineer-ii?cmpid=JAL", "https://www.amazon.jobs/en/jobs/3019817"],
      ["https://amazon.jobs/en-gb/jobs/3019817/", "https://www.amazon.jobs/en/jobs/3019817"],
      ["https://account.amazon.jobs/en-US/jobs/2849939/apply", "https://www.amazon.jobs/en/jobs/2849939"],
      ["https://careers.google.com/jobs/results/112233445566778899-software-engineer-iii/?src=Online", "https://www.google.com/about/careers/applications/jobs/results/112233445566778899"],
      ["https://www.google.com/about/careers/applications/jobs/results/112233445566778899-software-engineer-iii?location=Bengaluru", "https://www.google.com/about/careers/applications/jobs/results/112233445566778899"],
      ["https://jobs.careers.microsoft.com/global/en/job/1577325/Software-Engineering---Internship-Opportunities", "https://jobs.careers.microsoft.com/global/en/job/1577325"],
      ["https://careers.microsoft.com/students/us/en/job/1259469/Data-Science-Intern", "https://careers.microsoft.com/students/us/en/job/1259469"],
      ["https://apply.careers.microsoft.com/careers/job/1970393556625300?utm_source=alert", "https://apply.careers.microsoft.com/careers/job/1970393556625300"],
    ];
    for (const [raw, url] of cases) expect(allowedJobUrl(raw)?.url).toBe(url);
    for (const rejected of ["https://www.amazon.jobs/en/search?base_query=sde", "https://account.amazon.jobs/en-US/applicant/dashboard",
      "https://www.google.com/about/careers/applications/jobs/results/?q=engineer", "https://www.google.com/search?q=jobs",
      "https://jobs.careers.microsoft.com/global/en/search?q=engineer", "https://amazon.jobs.evil.example/en/jobs/1"]) expect(allowedJobUrl(rejected)).toBeNull();
    const links = alertLinks(message('<p>Jobs matching your alert</p><a href="https://www.amazon.jobs/en/jobs/3019817/software-development-engineer-ii">Software Development Engineer II</a>'
      + '<a href="https://amazon.jobs/en/jobs/3019817">View job</a>'
      + '<a href="https://www.google.com/about/careers/applications/jobs/results/1122-software-engineer">Software Engineer III, Pixel</a>'
      + '<a href="https://jobs.careers.microsoft.com/global/en/job/1577325/Software-Engineer">Software Engineer</a>'));
    expect(links.map(link => [link.title, link.company])).toEqual([["Software Development Engineer II", "Amazon"], ["Software Engineer III, Pixel", "Google"], ["Software Engineer", "Microsoft"]]);
  });

  it("accepts SmartRecruiters, Workable, Recruitee and Workday job pages with the company from the URL", () => {
    const cases: Array<[string, string, string]> = [
      ["https://jobs.smartrecruiters.com/Freshworks/743999833988998-software-engineer?trid=x", "https://jobs.smartrecruiters.com/Freshworks/743999833988998", "Freshworks"],
      ["https://smartrecruiters.com/Freshworks/744000017063077", "https://jobs.smartrecruiters.com/Freshworks/744000017063077", "Freshworks"],
      ["https://apply.workable.com/hugging-face/j/c1b1b0b3e8/", "https://apply.workable.com/hugging-face/j/C1B1B0B3E8", "Hugging Face"],
      ["https://acme.workable.com/j/0A1B2C3D4E", "https://apply.workable.com/acme/j/0A1B2C3D4E", "Acme"],
      ["https://box8.recruitee.com/o/software-developersr-software-developer-sde-1-2?source=mail", "https://box8.recruitee.com/o/software-developersr-software-developer-sde-1-2", "Box8"],
      ["https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/India-Bengaluru/Senior-Software-Engineer_JR1990001?source=jobalert",
        "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/India-Bengaluru/Senior-Software-Engineer_JR1990001", "Nvidia"],
      ["https://salesforce.wd12.myworkdayjobs.com/External_Career_Site/details/Software-Engineer_R-12345", "https://salesforce.wd12.myworkdayjobs.com/External_Career_Site/details/Software-Engineer_R-12345", "Salesforce"],
    ];
    for (const [raw, url, company] of cases) {
      expect(allowedJobUrl(raw)?.url).toBe(url);
      expect(alertLinks(message(`<a href="${raw}">Backend Engineer</a>`))[0]?.company).toBe(company);
    }
    for (const rejected of ["https://careers.smartrecruiters.com/Freshworks/pd", "https://jobs.smartrecruiters.com/Freshworks", "https://apply.workable.com/acme/",
      "https://www.workable.com/j/0A1B2C3D4E", "https://box8.recruitee.com/", "https://www.recruitee.com/o/some-offer", "https://recruitee.com/o/some-offer",
      "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite", "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/login"]) expect(allowedJobUrl(rejected)).toBeNull();
  });

  it("accepts Indian boards and country domains of Indeed and Glassdoor", () => {
    const cases: Array<[string, string]> = [
      ["https://www.foundit.in/job/software-engineer-cyncly-pune-40360119?searchId=abc", "https://www.foundit.in/job/software-engineer-cyncly-pune-40360119"],
      ["https://www.instahyre.com/job-260762-software-engineer-at-instabase-work-from-home/?utm_source=email", "https://www.instahyre.com/job-260762-software-engineer-at-instabase-work-from-home"],
      ["https://cutshort.io/job/Senior-Backend-Engineer-Mira-Network--nSw4quel?utm_medium=email", "https://cutshort.io/job/Senior-Backend-Engineer-Mira-Network--nSw4quel"],
      ["https://www.hirist.tech/j/software-engineer-java-1668051?jobPos=2", "https://www.hirist.tech/j/software-engineer-java-1668051"],
      ["https://www.hirist.com/j/lead-java-engineer-1674337", "https://www.hirist.com/j/lead-java-engineer-1674337"],
      ["https://www.iimjobs.com/j/product-manager-1660730?jobPos=10", "https://www.iimjobs.com/j/product-manager-1660730"],
      ["https://wellfound.com/company/acme-labs/jobs/2984512-backend-engineer", "https://wellfound.com/company/acme-labs/jobs/2984512-backend-engineer"],
      ["https://www.indeed.co.in/rc/clk?jk=5a6b7c&from=ja", "https://www.indeed.co.in/viewjob?jk=5a6b7c"],
      ["https://www.glassdoor.co.in/job-listing/sde-acme-JV_IC2940587_KO0,3_KE4,8.htm?jl=1009", "https://www.glassdoor.co.in/job-listing/sde-acme-JV_IC2940587_KO0,3_KE4,8.htm"],
    ];
    for (const [raw, url] of cases) expect(allowedJobUrl(raw)?.url).toBe(url);
    expect(alertLinks(message('<a href="https://wellfound.com/company/acme-labs/jobs/2984512-backend-engineer">Backend Engineer</a>'))[0]?.company).toBe("Acme Labs");
    for (const rejected of ["https://www.foundit.in/srp/results?query=java", "https://www.foundit.in/job/", "https://www.instahyre.com/java-software-engineer-jobs/",
      "https://www.instahyre.com/candidate/opportunities/", "https://cutshort.io/jobs/backend-jobs", "https://www.hirist.tech/c/java-jobs", "https://www.iimjobs.com/k/product-manager-jobs",
      "https://www.indeed.co.in/jobs?q=sde", "https://indeed.co.in.evil.example/viewjob?jk=1", "https://www.glassdoor.co.in/Job/bengaluru-sde-jobs-SRCH_IL.0,9.htm"]) expect(allowedJobUrl(rejected)).toBeNull();
  });

  it("reads a plain-text Naukri-style digest and an HTML Internshala-style digest, skipping tracking and search links", () => {
    const text = ["Jobs based on your profile", "", "Software Engineer - Acme Technologies", "https://www.naukri.com/job-listings-software-engineer-acme-technologies-bengaluru-2-to-5-years-061224500123?src=jobalert",
      "", "Backend Developer: https://www.foundit.in/job/backend-developer-zeta-bengaluru-bangalore-61169721", "",
      "Apply now: https://www.naukri.com/job-listings-software-engineer-acme-technologies-bengaluru-2-to-5-years-061224500123",
      "View all jobs: https://www.naukri.com/software-engineer-jobs", "Unsubscribe: https://www.naukri.com/mnjuser/unsubscribe?id=1"].join("\r\n");
    expect(alertLinks(message("", text)).map(link => [link.title, link.url])).toEqual([
      ["Software Engineer - Acme Technologies", "https://www.naukri.com/job-listings-software-engineer-acme-technologies-bengaluru-2-to-5-years-061224500123"],
      ["Backend Developer", "https://www.foundit.in/job/backend-developer-zeta-bengaluru-bangalore-61169721"],
    ]);
    const html = `<table><tr><td><a href="https://internshala.com/internship/detail/data-science-internship-at-acme1796791149?utm_source=alert"><span style="font-weight:600">Data Science</span></a>
      <a href="https://click.example.net/ls/click?upn=abc">Data Science</a></td></tr>
      <tr><td><a href='https://www.hirist.tech/j/sde-ii-java-1581855?jobPos=1'>SDE II &#8211; Java</a></td></tr>
      <tr><td><a href="https://internshala.com/internships/data-science-internship">See all internships</a></td></tr></table>`;
    expect(alertLinks(message(html)).map(link => [link.title, link.url, link.company])).toEqual([
      ["Data Science", "https://internshala.com/internship/detail/data-science-internship-at-acme1796791149", "Company not listed"],
      ["SDE II \u2013 Java", "https://www.hirist.tech/j/sde-ii-java-1581855", "Company not listed"],
    ]);
  });

  it("stops at the per-message link limit", () => {
    const html = Array.from({ length: 60 }, (_, index) => `<a href="https://www.amazon.jobs/en/jobs/${1000 + index}/sde">Engineer ${index}</a>`).join("");
    expect(alertLinks(message(html))).toHaveLength(50);
  });
});
