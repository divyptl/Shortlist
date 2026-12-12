import {expect,it} from "vitest";
import {foundOn,platforms,searchLink} from "./platforms";
it("recognizes platform hostnames and excludes lookalikes",()=>{
 for(const site of platforms) expect(foundOn(site.search)).toBe(site.name);
 expect(foundOn("https://simplify.jobs.example.org/test")).toBeNull();
 expect(foundOn("https://app.joinhandshake.com/stu/jobs/123")).toBe("Handshake");
});
it("encodes supported query fields and leaves unsupported searches alone",()=>{
 const builtIn=platforms.find(p=>p.name==="Built In")!;
 expect(new URL(searchLink(builtIn,"C++ developer","IN")).searchParams.get("search")).toBe("C++ developer");
 expect(new URL(searchLink(builtIn,"C++ developer","IN")).searchParams.has("country")).toBe(false);
 for(const site of platforms.filter(p=>!p.keyword)) expect(searchLink(site,"role","FR")).toBe(new URL(site.search).href);
});
