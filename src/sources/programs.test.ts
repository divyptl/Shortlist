import { describe, expect, it } from "vitest";
import { pageText, privateAddress, programChanges, readProgramPage } from "./programs";

const words = "The summer research program invites undergraduate students from all over India to work with faculty members on research projects for eight weeks every summer, with a stipend and a certificate at the end.";
const html = (body: string, head = "<title>Program</title>") => `<html><head>${head}<style>p{}</style></head><body>${body}</body></html>`;
const publicHost = async () => ["14.139.38.5"];
const signal = () => new AbortController().signal;
type Reply = { status?: number; headers?: Record<string, string>; body?: string };
function server(pages: Record<string, Reply>) {
  const asked: string[] = [];
  const fetcher = (async (input: URL | string) => {
    const url = String(input); asked.push(url);
    const reply = pages[url];
    if (!reply) return new Response("missing", { status: 404 });
    return new Response(reply.body ?? "", { status: reply.status ?? 200, headers: { "content-type": "text/html; charset=utf-8", ...reply.headers } });
  }) as unknown as typeof fetch;
  return { fetcher, asked };
}

describe("pageText", () => {
  it("keeps readable text one block per line and drops scripts, styles, comments and repeats", () => {
    expect(pageText(html(`<nav>Home</nav><!-- hidden --><script>var x = "<p>no</p>";</script><h1>SURGE&nbsp;2027</h1>
      <p>Applications open on <b>1 Feb</b>.<br>Last date &amp; time: 28 Feb</p><ul><li>Stipend &#8377;10,000</li><li>Home</li><li>Apply &rarr; &unknownthing;now</li></ul>`)))
      .toBe("Home\nSURGE 2027\nApplications open on 1 Feb .\nLast date & time: 28 Feb\nStipend ₹10,000\nApply → now");
  });
});

describe("programChanges", () => {
  const before = "SURGE 2026\nApplications closed\nContact: surge@iitk.ac.in";
  it("reports new lines about applications or dates", () => {
    expect(programChanges(before, before + "\nApplications for SURGE 2027 are open\nResults will be announced on 15 April")).toEqual([
      "Applications for SURGE 2027 are open", "Results will be announced on 15 April"]);
  });
  it("ignores today's date, counters, last-updated stamps, copyright lines, removed lines and unrelated text", () => {
    expect(programChanges(before + "\n13-12-2026", before + "\n14-12-2026\nVisitors: 10293\nLast updated on 14 December 2026\n© 2026 IIT Kanpur. All Rights Reserved.\nOur campus has a lake")).toEqual([]);
    expect(programChanges(before, "SURGE 2026")).toEqual([]);
    expect(programChanges(before, before.toUpperCase())).toEqual([]);
  });
});

describe("privateAddress", () => {
  it("refuses loopback, private, link-local and shared addresses, and allows public ones", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:192.168.1.1", "not an address"]) {
      expect(privateAddress(address), address).toBe(true);
    }
    for (const address of ["14.139.38.5", "172.32.0.1", "8.8.8.8", "2606:4700::1111"]) expect(privateAddress(address), address).toBe(false);
  });
});

describe("readProgramPage", () => {
  it("follows redirects to the final page", async () => {
    const { fetcher, asked } = server({
      "https://surge.iitk.ac.in/": { status: 301, headers: { location: "https://iitk.ac.in/ooa/surge/" } },
      "https://iitk.ac.in/ooa/surge/": { body: html(`<p>${words}</p>`) },
    });
    const text = await readProgramPage("https://surge.iitk.ac.in/", fetcher, signal(), publicHost);
    expect(asked).toEqual(["https://surge.iitk.ac.in/", "https://iitk.ac.in/ooa/surge/"]);
    expect(text.split("\n")[0]).toBe(words);
  });

  it("decodes ISO-8859-1 pages byte for byte", async () => {
    const body = Buffer.concat([Buffer.from(`<p>${words}</p><p>`), Buffer.from([0x43, 0x61, 0x66, 0xe9]), Buffer.from("</p>")]);
    const fetcher = (async () => new Response(body, { headers: { "content-type": "text/html;charset=ISO-8859-1" } })) as unknown as typeof fetch;
    expect((await readProgramPage("https://webjapps.ias.ac.in/SEP/", fetcher, signal(), publicHost)).split("\n")[1]).toBe("Café");
  });

  it("refuses pages on private networks, including through a redirect or a host that resolves privately", async () => {
    const { fetcher, asked } = server({ "https://example.ac.in/": { status: 302, headers: { location: "http://127.0.0.1/admin" } } });
    await expect(readProgramPage("https://example.ac.in/", fetcher, signal(), publicHost)).rejects.toThrow("public website");
    expect(asked).toEqual(["https://example.ac.in/"]);
    await expect(readProgramPage("https://intranet.example.ac.in/", fetcher, signal(), async () => ["10.0.0.5"])).rejects.toThrow("public website");
    await expect(readProgramPage("https://router.local/", fetcher, signal(), publicHost)).rejects.toThrow("public website");
    await expect(readProgramPage("https://gone.example.ac.in/", fetcher, signal(), async () => { throw new Error("ENOTFOUND"); })).rejects.toThrow("could not be found");
    expect(asked).toHaveLength(1);
  });

  it("explains PDFs, bot checks, script-only pages, missing pages and redirect loops", async () => {
    const { fetcher } = server({
      "https://a.ac.in/notice.pdf": { headers: { "content-type": "application/pdf" }, body: "%PDF" },
      "https://a.ac.in/blocked": { body: html("<p>Checking your browser</p>", "<title>Just a moment...</title>") },
      "https://a.ac.in/app": { body: html('<div id="root"></div><script src="/app.js"></script>') },
      "https://a.ac.in/loop": { status: 302, headers: { location: "https://a.ac.in/loop" } },
    });
    await expect(readProgramPage("https://a.ac.in/notice.pdf", fetcher, signal(), publicHost)).rejects.toThrow("is a PDF");
    await expect(readProgramPage("https://a.ac.in/blocked", fetcher, signal(), publicHost)).rejects.toThrow("blocks automatic visits");
    await expect(readProgramPage("https://a.ac.in/app", fetcher, signal(), publicHost)).rejects.toThrow("almost no text");
    await expect(readProgramPage("https://a.ac.in/missing", fetcher, signal(), publicHost)).rejects.toThrow("HTTP 404");
    await expect(readProgramPage("https://a.ac.in/loop", fetcher, signal(), publicHost)).rejects.toThrow("too many times");
  });
});
