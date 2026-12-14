import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { OfflineError, offlineCode, SourceError } from "../contracts/types";

/** Resolves a host name to its addresses; tests pass their own. */
export type Resolver = (hostname: string) => Promise<string[]>;
const resolveHost: Resolver = async hostname => (await dnsLookup(hostname, { all: true, verbatim: true })).map(entry => entry.address);

const MAX_PAGE_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 20_000;
/** Kept text, so a long page stays small in the database. */
export const MAX_PROGRAM_TEXT = 20_000;
/** Pages with less readable text than this are built by scripts or blocked, and cannot be watched. */
const MIN_WORDS = 25;
const UA = "Shortlist/1.0 (+self-hosted opportunity discovery)";

/** Loopback, private, link-local, carrier-grade NAT and other non-public addresses: a watched page never reaches these. */
export function privateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const [a = 0, b = 0] = address.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (version === 6) {
    const lower = address.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped) return privateAddress(mapped[1]!);
    return lower === "::" || lower === "::1" || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || /^ff/.test(lower);
  }
  return true;
}

/** Only public web pages: http(s), a real domain name and public addresses. */
async function checkUrl(url: URL, resolve: Resolver) {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new SourceError("Program pages must be web pages (http or https).");
  if (url.username || url.password) throw new SourceError("Program pages can't include a user name or password.");
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(host) || !host.includes(".") || /\.(?:local|localhost|internal|lan|home|arpa)$/.test(host) || host === "localhost") {
    throw new SourceError("Program pages must be on a public website.");
  }
  let addresses: string[];
  try { addresses = await resolve(host); } catch (error) {
    // No DNS at all (EAI_AGAIN) is the connection, not the link. ENOTFOUND is a bad link unless the sync finds the whole network down.
    const code = offlineCode(error);
    if (code && code !== "ENOTFOUND") throw new OfflineError(code);
    throw new SourceError("The program’s website could not be found. Check the link.");
  }
  if (!addresses.length || addresses.some(privateAddress)) throw new SourceError("Program pages must be on a public website.");
}

function charset(contentType: string) {
  const name = /charset=["']?([\w-]+)/i.exec(contentType)?.[1]?.toLowerCase() ?? "utf-8";
  try { return new TextDecoder(name); } catch { return new TextDecoder("utf-8"); }
}

async function readBody(response: Response): Promise<Uint8Array> {
  if (Number(response.headers.get("content-length")) > MAX_PAGE_BYTES) throw new SourceError("Program page response is too large");
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_PAGE_BYTES) { await reader.cancel(); throw new SourceError("Program page response is too large"); }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

/**
 * Downloads one public web page and returns its readable text, one line per block. Redirects are followed by hand,
 * at most five, and every hop is checked to be public, so a page can never send Shortlist into your own network.
 */
export async function readProgramPage(address: string, fetcher: typeof fetch, signal: AbortSignal, resolve: Resolver = resolveHost): Promise<string> {
  let url = new URL(address);
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error("Program page request timed out")), TIMEOUT_MS);
  try {
    for (let hop = 0; ; hop++) {
      await checkUrl(url, resolve);
      let response: Response;
      try {
        response = await fetcher(url, { signal: controller.signal, redirect: "manual",
          headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml;q=0.9,text/plain;q=0.5" } });
      } catch (error) {
        if (signal.aborted) throw new SourceError("Source request aborted");
        throw new SourceError(error instanceof Error && /timed out|abort/i.test(error.message) ? "Program page request timed out" : "The program’s website didn’t respond. Shortlist will try again later.");
      }
      if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
        if (hop === MAX_REDIRECTS) throw new SourceError("Program page redirected too many times.");
        url = new URL(response.headers.get("location")!, url);
        continue;
      }
      if (!response.ok) throw new SourceError(`Provider returned HTTP ${response.status}`);
      const type = response.headers.get("content-type") ?? "text/html";
      if (/application\/pdf/i.test(type)) throw new SourceError("This link is a PDF. Use the program's web page that links to it instead.");
      if (!/text\/html|application\/xhtml|text\/plain/i.test(type)) throw new SourceError("This link isn't a web page. Use the program's web page instead.");
      const html = charset(type).decode(await readBody(response));
      if (/<title>\s*(?:just a moment|attention required)/i.test(html) || /challenges\.cloudflare\.com/i.test(html)) {
        throw new SourceError("This website blocks automatic visits, so Shortlist can't watch it. Check the page yourself.");
      }
      const text = /text\/plain/i.test(type) ? html.replace(/\r/g, "").split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n") : pageText(html);
      if (text.split(/\s+/).filter(Boolean).length < MIN_WORDS) {
        throw new SourceError("This page shows almost no text without JavaScript, so Shortlist can't read it. Try a different page for the program.");
      }
      return text.slice(0, MAX_PROGRAM_TEXT);
    }
  } finally { clearTimeout(timer); signal.removeEventListener("abort", abort); }
}

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", copy: "©",
  rarr: "→", larr: "←", uarr: "↑", darr: "↓", raquo: "»", laquo: "«", bull: "•", middot: "·", trade: "™", reg: "®", deg: "°", times: "×", rsaquo: "›", lsaquo: "‹", shy: "", zwnj: "", zwj: "" };
function decode(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const value = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(value) && value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : " ";
    }
    return ENTITIES[code] ?? ENTITIES[code.toLowerCase()] ?? " ";
  });
}

/** The readable text of an HTML page: scripts, styles and markup removed, one line per paragraph, heading, list item or cell. */
export function pageText(html: string): string {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(?:br|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/?(?:p|div|section|article|header|footer|nav|aside|main|li|ul|ol|h[1-6]|tr|td|th|table|tbody|thead|dt|dd|dl|blockquote|pre|form|fieldset|figure|figcaption|option|label|button)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  const seen = new Set<string>(); const lines: string[] = [];
  for (const raw of decode(body).split("\n")) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line || seen.has(line)) continue;
    seen.add(line); lines.push(line);
  }
  return lines.join("\n");
}

/** Lines that change on their own: today's date, visitor counters, "last updated" stamps and copyright notices. */
const NOISE = /last\s+(?:updated|modified|reviewed)|updated\s+on|visitors?|hits?\s*:|page\s+views?|copyright|©|all rights reserved|server time|current date|today\s*:/i;
const BARE = /^[\s\d:/.,\-–—|()]*(?:am|pm|ist|utc|gmt)?[\s\d:/.,\-–—|()]*$/i;
/** New text worth an email: about applying, deadlines, results or dates. */
const SIGNAL = /\b(?:appl(?:y|ying|ied|ication|ications|icants?)|deadline|last\s+date|due\s+date|closing|register|registration|enrol|open(?:s|ed)?|invit(?:e|es|ed|ing)|announce(?:d|ment|ments)?|notification|notice|advertisement|circular|call\s+for|result(?:s)?|selected|shortlist(?:ed)?|merit\s+list|eligib(?:le|ility)|stipend|fellowship|internship|extended|portal|form)\b/i;
const DATE = /\b(?:20\d\d|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b|\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/i;

/** Lines in `next` that were not in `previous` and talk about applications or dates; noise lines never count. */
export function programChanges(previous: string, next: string): string[] {
  const before = new Set(previous.split("\n").map(line => line.trim().toLowerCase()));
  const found: string[] = [];
  for (const line of next.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || before.has(trimmed.toLowerCase()) || BARE.test(trimmed) || NOISE.test(trimmed)) continue;
    if (!SIGNAL.test(trimmed) && !DATE.test(trimmed)) continue;
    found.push(trimmed.length > 300 ? trimmed.slice(0, 297) + "…" : trimmed);
    if (found.length === 10) break;
  }
  return found;
}
