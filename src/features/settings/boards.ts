const hosts = {
  "boards.greenhouse.io":"greenhouse","job-boards.greenhouse.io":"greenhouse",
  "jobs.lever.co":"lever","jobs.eu.lever.co":"lever","jobs.ashbyhq.com":"ashby",
} as const;
export function detectBoard(value:string) {
  try {
    const url=new URL(value);
    if (!["https:","http:"].includes(url.protocol) || !Object.hasOwn(hosts,url.hostname)) return null;
    const provider=hosts[url.hostname as keyof typeof hosts];
    const slug=url.pathname.split("/")[1];
    if (!slug || !/^[\w-]{1,120}$/.test(slug)) return null;
    return {provider,slug,region:url.hostname==="jobs.eu.lever.co"?"eu" as const:"global" as const};
  } catch { return null; }
}
export const starterBoards = [
  ["Cloudflare","https://boards.greenhouse.io/cloudflare"],
  ["Spotify","https://jobs.lever.co/spotify"],
  ["Linear","https://jobs.ashbyhq.com/linear"],
] as const;
