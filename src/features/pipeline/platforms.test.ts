import {expect,it} from "vitest";
import {foundOn,platforms,searchLink} from "./platforms";
it("recognizes platform hostnames and excludes lookalikes",()=>{
 for(const site of platforms) expect(foundOn(site.search)).toBe(site.name);
 expect(foundOn("https://simplify.jobs.example.org/test")).toBeNull();
 expect(foundOn("https://app.joinhandshake.com/stu/jobs/123")).toBe("Handshake");
});
it("names the company board system a job page is hosted on without offering it as a search shortcut",()=>{
 expect(foundOn("https://jobs.smartrecruiters.com/Freshworks/7440-engineer")).toBe("SmartRecruiters");
 expect(foundOn("https://apply.workable.com/acme/j/ABC123/")).toBe("Workable");
 expect(foundOn("https://bunq.recruitee.com/o/engineer")).toBe("Recruitee");
 expect(foundOn("https://job-boards.greenhouse.io/stripe/jobs/1")).toBe("Greenhouse");
 expect(foundOn("https://recruitee.com.evil.example/o/x")).toBeNull();
 expect(platforms.map(p=>p.name)).not.toContain("Workable");
});
it("encodes supported query fields and leaves unsupported searches alone",()=>{
 const builtIn=platforms.find(p=>p.name==="Built In")!;
 expect(new URL(searchLink(builtIn,"C++ developer","IN")).searchParams.get("search")).toBe("C++ developer");
 expect(new URL(searchLink(builtIn,"C++ developer","IN")).searchParams.has("country")).toBe(false);
 for(const site of platforms.filter(p=>!p.keyword&&!p.keywordPath)) expect(searchLink(site,"role","FR")).toBe(new URL(site.search).href);
});
it("builds the verified Indian platform searches and labels their job pages",()=>{
 const site=(name:string)=>platforms.find(p=>p.name===name)!;
 expect(searchLink(site("Internshala"),"Data Analyst","IN")).toBe("https://internshala.com/internships/keywords-data-analyst/");
 expect(searchLink(site("Internshala"),"C++ / Go")).toBe("https://internshala.com/internships/keywords-c-go/");
 expect(searchLink(site("Internshala"),"++")).toBe("https://internshala.com/internships/");
 expect(searchLink(site("Naukri"),"product manager")).toBe("https://www.naukri.com/jobs-in-india?k=product+manager");
 expect(searchLink(site("LinkedIn"),"analyst","IN")).toBe("https://www.linkedin.com/jobs/search/");
 expect(foundOn("https://internshala.com/internship/detail/data-analyst-internship-at-acme1796791149")).toBe("Internshala");
 expect(foundOn("https://unstop.com/jobs/iot-engineer-sensorspine-pvt-ltd-1858552")).toBe("Unstop");
 expect(foundOn("https://www.naukri.com/job-listings-product-manager-acme-bengaluru-3-to-7-years-300725506789")).toBe("Naukri");
 expect(foundOn("https://in.linkedin.com/jobs/view/4242")).toBe("LinkedIn");
 expect(foundOn("https://in.indeed.com/viewjob?jk=abc")).toBe("Indeed India");
 expect(foundOn("https://www.indeed.com/viewjob?jk=abc")).toBeNull();
 expect(foundOn("https://naukri.com.evil.example/job-listings-x-1")).toBeNull();
});
