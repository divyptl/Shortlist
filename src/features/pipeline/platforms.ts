// Prefill parameters are listed only where the public search URL was checked to honor them (12 December 2026).
// Internshala filters by a "keywords-<slug>" path segment; Naukri honors k on jobs-in-india. Unstop drops searchTerm,
// and LinkedIn and Indeed India would not load a search without sign-in or a bot check, so those link to the search page.
// Every other platform links to its search page. Shortlist never fetches these sites.
type Platform = { name:string; domains:string[]; search:string; keyword?:string; keywordPath?:string; country?:string };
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
  {name:"Internshala",domains:["internshala.com"],search:"https://internshala.com/internships/",keywordPath:"keywords-"},
  {name:"Unstop",domains:["unstop.com"],search:"https://unstop.com/internship"},
  {name:"Naukri",domains:["naukri.com"],search:"https://www.naukri.com/jobs-in-india",keyword:"k"},
  {name:"LinkedIn",domains:["linkedin.com"],search:"https://www.linkedin.com/jobs/search/"},
  {name:"Indeed India",domains:["in.indeed.com"],search:"https://in.indeed.com/"},
];
// Company job board systems Shortlist syncs directly. They have no cross-company search, so they get no shortcut,
// but a job page hosted on one still reports where it was found.
const boardSystems:Array<{name:string;domains:string[]}> = [
  {name:"Greenhouse",domains:["greenhouse.io"]},{name:"Lever",domains:["lever.co"]},{name:"Ashby",domains:["ashbyhq.com"]},
  {name:"SmartRecruiters",domains:["smartrecruiters.com"]},{name:"Workable",domains:["workable.com"]},{name:"Recruitee",domains:["recruitee.com"]},
];
const slug=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
export function foundOn(value:string|null) {
  if(!value) return null;
  try {
    const url=new URL(value);
    if(!["https:","http:"].includes(url.protocol)) return null;
    const host=url.hostname.toLowerCase();
    return [...platforms,...boardSystems].find(p=>p.domains.some(d=>host===d || host.endsWith("."+d)))?.name ?? null;
  } catch {return null;}
}
export function searchLink(platform:Platform, role?:string, country?:string) {
  const url=new URL(platform.search);
  if(platform.keyword && role) url.searchParams.set(platform.keyword,role);
  if(platform.keywordPath && role && slug(role)) url.pathname=url.pathname.replace(/\/?$/,"/")+platform.keywordPath+slug(role)+"/";
  if(platform.country && country) url.searchParams.set(platform.country,country);
  return url.href;
}
