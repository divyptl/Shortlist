import {expect,it} from "vitest";
import {foundOn,platforms,searchLink} from "./platforms";
it("recognizes platform hostnames and excludes lookalikes",()=>{
 for(const site of platforms) expect(foundOn(site.search)).toBe(site.name);
 expect(foundOn("https://simplify.jobs.example.org/test")).toBeNull();
 expect(foundOn("https://app.joinhandshake.com/stu/jobs/123")).toBe("Handshake");
});
it("encodes supported query fields and leaves unsupported searches alone",()=>{
 const idealist=platforms.find(p=>p.name==="Idealist")!;
 const query=new URL(searchLink(idealist,"C++ developer","IN")).searchParams;
 expect([query.get("q"),query.get("country")]).toEqual(["C++ developer","IN"]);
 expect(searchLink(platforms[0]!,"role","FR")).toBe(platforms[0]!.search);
});
