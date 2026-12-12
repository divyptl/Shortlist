// Prefill parameters are listed only where the public search URL was checked to honor them (12 December 2026).
// Every other platform links to its search page. Shortlist never fetches these sites.
type Platform = { name:string; domains:string[]; search:string; keyword?:string; country?:string };
export const platforms: Platform[] = [
  {name:"Wellfound",domains:["wellfound.com"],search:"https://wellfound.com/jobs"},
  {name:"Work at a Startup",domains:["workatastartup.com","ycombinator.com"],search:"https://www.workatastartup.com/jobs"},
  {name:"Underdog.io",domains:["underdog.io"],search:"https://underdog.io/"},
  {name:"Built In",domains:["builtin.com"],search:"https://builtin.com/jobs",keyword:"search"},
  {name:"Handshake",domains:["joinhandshake.com"],search:"https://app.joinhandshake.com/stu/postings"},
  {name:"RippleMatch",domains:["ripplematch.com"],search:"https://ripplematch.com/jobs/"},
  {name:"WayUp",domains:["wayup.com"],search:"https://www.wayup.com/"},
  {name:"Simplify",domains:["simplify.jobs"],search:"https://simplify.jobs/jobs"},
  {name:"Idealist",domains:["idealist.org"],search:"https://www.idealist.org/en/jobs"},
  {name:"Tech Jobs for Good",domains:["techjobsforgood.com"],search:"https://techjobsforgood.com/jobs/"},
];
export function foundOn(value:string|null) {
  if(!value) return null;
  try {
    const url=new URL(value);
    if(!["https:","http:"].includes(url.protocol)) return null;
    const host=url.hostname.toLowerCase();
    return platforms.find(p=>p.domains.some(d=>host===d || host.endsWith("."+d)))?.name ?? null;
  } catch {return null;}
}
export function searchLink(platform:Platform, role?:string, country?:string) {
  const url=new URL(platform.search);
  if(platform.keyword && role) url.searchParams.set(platform.keyword,role);
  if(platform.country && country) url.searchParams.set(platform.country,country);
  return url.href;
}
