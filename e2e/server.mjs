import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SMTPServer } from "smtp-server";
import { generate } from "selfsigned";
import { setDefaultCACertificates } from "node:tls";
import { createRequire } from "node:module";

const dir = mkdtempSync(join(tmpdir(), "shortlist-browser-"));
process.on("exit", () => rmSync(dir, {recursive:true,force:true}));
const cert = await generate([{ name:"commonName", value:"localhost" }], {
  algorithm:"sha256", extensions:[{name:"basicConstraints",cA:true},
    {name:"subjectAltName",altNames:[{type:7,ip:"127.0.0.1"},{type:2,value:"localhost"}]}],
});
setDefaultCACertificates([cert.cert]);
const inbox = new SMTPServer({key:cert.private,cert:cert.cert,secure:true,authOptional:true,disabledCommands:["AUTH"],
  onData(stream, _session, done) {
    const chunks = [];
    stream.on("data", chunk=>chunks.push(chunk));
    stream.on("error", done);
    stream.on("end",()=>{mkdirSync("test-results",{recursive:true});writeFileSync("test-results/received.eml",Buffer.concat(chunks));done();});
  },
});
await new Promise((resolve,reject)=>{inbox.once("error",reject);inbox.listen(38464,"127.0.0.1",resolve);});
Object.assign(process.env,{DATA_DIR:dir,TRACKER_PASSWORD:"",NEXT_TELEMETRY_DISABLED:"1",MAIL_TRANSPORT:"smtp",
  MAIL_FROM:"tracker@example.test", SMTP_HOST:"127.0.0.1",SMTP_PORT:"38464",SMTP_SECURE:"true",SMTP_USER:"",SMTP_PASS:"",
  // A local .env with Adzuna keys would add an Adzuna source that cannot reach its API here; set values win over .env.
  ADZUNA_APP_ID:"",ADZUNA_APP_KEY:""});
// Keep discovery offline and repeatable: public feeds answer with empty fixtures and other outbound hosts are refused.
const feeds = { "remotive.com": { jobs: [] }, "www.arbeitnow.com": { data: [], links: { next: null } },
  "boards-api.greenhouse.io": { jobs: [] }, "api.ashbyhq.com": { jobs: [] }, "api.lever.co": [],
  "api.smartrecruiters.com": { content: [], totalFound: 0 }, "apply.workable.com": { jobs: [] } };
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (Object.hasOwn(feeds, url.hostname)) return Promise.resolve(Response.json(feeds[url.hostname]));
  if (url.hostname.endsWith(".recruitee.com")) return Promise.resolve(Response.json({ offers: [] }));
  if (!["127.0.0.1", "localhost"].includes(url.hostname)) return Promise.reject(new TypeError("Browser tests do not contact " + url.hostname));
  return realFetch(input, init);
};
const require = createRequire(import.meta.url);
process.argv = [process.execPath,require.resolve("next/dist/bin/next"),"start","-H","127.0.0.1","-p","38463"];
require("next/dist/bin/next");
