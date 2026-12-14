import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { Stage } from "../src/contracts/types";

test("onboard, track each stage and receive the test email", async ({page})=>{
  await page.goto("/");
  await page.getByLabel("Internship",{exact:true}).check();
  await page.getByLabel("Which season?").selectOption("summer-2027");
  await page.getByRole("button",{name:"Continue",exact:true}).click();
  await page.getByLabel("Search countries").fill("India");
  await page.getByLabel("India",{exact:true}).check();
  await page.getByLabel("Skills",{exact:true}).fill("Python\nSQL");
  await page.getByLabel("Expected graduation year").fill("2027");
  await page.getByRole("button",{name:"Continue",exact:true}).click();
  await page.getByLabel("Notification email").fill("research@example.test");
  await page.getByRole("button",{name:"Create profile",exact:true}).click();
  await expect(page).toHaveURL(/\/discovery$/);
  await expect(page.getByText("Done. All sources checked.")).toBeVisible({timeout:60000});
  await expect(page.getByRole("listitem").filter({hasText:"Remotive"})).toBeVisible();
  // Company boards that list internships in India come with the profile.
  await expect(page.getByRole("listitem").filter({hasText:"Greenhouse · groww"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Manage sources"})).toBeVisible();
  await page.goto("/pipeline");
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Role",{exact:true}).fill("Python and Kubernetes intern");
  await dialog.getByLabel("Company",{exact:true}).fill("Mallow Observatory");
  await dialog.getByRole("button",{name:"Add application",exact:true}).click();
  // Focus returns to the search box after adding, where single-key shortcuts are ignored, so use the toolbar button.
  await page.getByRole("button",{name:"Add application",exact:true}).first().click();
  await dialog.getByLabel("Role",{exact:true}).fill("python and kubernetes intern");
  await dialog.getByLabel("Company",{exact:true}).fill("Mallow Observatory, Inc.");
  await dialog.getByRole("button",{name:"Add application",exact:true}).click();
  await expect(dialog.getByText("You may already be tracking this role")).toBeVisible();
  await expect(dialog.getByRole("button",{name:"Add anyway",exact:true})).toBeVisible();
  await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
  await page.getByRole("link",{name:"Python and Kubernetes intern"}).first().click();
  await expect(page.getByRole("heading",{name:"Message templates"})).toBeVisible();
  await expect(page.getByLabel("Message",{exact:true})).toHaveValue(/Mallow Observatory/);
  await expect(page.getByText("You meet 1 of 2 requirements",{exact:true})).toBeVisible();
  await expect(page.getByText("Kubernetes",{exact:true})).toBeVisible();
  await expect(page.getByText("No one you know at Mallow Observatory yet.")).toBeVisible();
  const detailScan=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21aa"]).analyze();
  expect(detailScan.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),"application detail").toEqual([]);
  for (const stage of Stage.options.slice(1)) {
    await page.getByRole("combobox",{name:"Application stage"}).click();
    await page.getByRole("option",{name:stage,exact:true}).click();
    await expect(page.getByText("Moved to "+stage+".",{exact:true})).toBeVisible();
  }
  await page.goto("/profile");
  await page.getByLabel("Resume file").setInputFiles({name:"resume.txt",mimeType:"text/plain",buffer:Buffer.from("Python, SQL and Docker projects.")});
  await expect(page.getByText("Found 3 skills. Job matches now use them.")).toBeVisible();
  await expect(page.getByRole("list",{name:"Skills from your resume"})).toContainText("Docker");
  await page.goto("/discovery");
  await expect(page.getByLabel("Season")).toHaveValue("profile");
  await expect(page.getByText("No Summer 2027 jobs yet",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Show every season"}).click();
  await page.getByText("Why this match").first().click();
  await expect(page.getByText("1 of 2 skills",{exact:true})).toBeVisible();
  await page.getByLabel("Skills",{exact:true}).selectOption("all");
  await expect(page.getByText("No jobs match these filters",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Clear filters"}).first().click();
  await expect(page.getByRole("list",{name:"Jobs"})).toContainText("Python and Kubernetes intern");
  await page.goto("/settings");
  await page.getByLabel("Paste a careers URL").fill("https://jobs.eu.lever.co/example");
  await expect(page.getByLabel("Company site")).toHaveValue("example");
  await page.getByLabel("Boards, one per line").fill("jobs.ashbyhq.com/linear\nlever:exampleco\nnot a board!");
  await page.getByRole("button",{name:"Preview",exact:true}).click();
  await expect(page.getByRole("table",{name:"Board preview"}).getByRole("row")).toHaveCount(4);
  await page.getByRole("button",{name:"Add 2 boards",exact:true}).click();
  await expect(page.locator(".settings-source-list").getByText("Ashby · linear",{exact:true})).toBeVisible();
  page.once("dialog", dialog => void dialog.accept());
  await page.getByRole("button",{name:"Remove Ashby · linear"}).click();
  await expect(page.getByText("Ashby · linear removed.")).toBeVisible();
  await expect(page.locator(".settings-source-list").getByText("Ashby · linear",{exact:true})).toHaveCount(0);
  await page.goto("/profile");
  await expect(page.getByLabel("Send alerts to")).toHaveValue("research@example.test");
  await page.getByText("Email setup and test").click();
  await expect(page.getByLabel("Mail status")).toContainText("Ready");
  await page.getByRole("button",{name:"Send test",exact:true}).click();
  await expect(page.getByText("Accepted by 127.0.0.1 for research@example.test. Check inbox and spam.",{exact:true})).toBeVisible();
  await expect.poll(()=>{try{return readFileSync("test-results/received.eml","utf8");}catch{return "";}}).toContain("Subject: Shortlist test email");
  const email=readFileSync("test-results/received.eml","utf8");
  for(const text of ["research@example.test","text/plain","text/html"]) expect(email).toContain(text);
  await page.goto("/");
  await expect(page).toHaveURL(/\/discovery$/);
  await page.goto("/dashboard");
  await page.getByRole("button",{name:"Set goal",exact:true}).click();
  await page.getByLabel("Applications per week").fill("3");
  await page.getByRole("button",{name:"Save",exact:true}).click();
  await expect(page.getByRole("progressbar",{name:"Applications this week"})).toBeVisible();
  for(const route of ["today","pipeline","discovery","profile","dashboard","settings"]) {
    await page.goto("/"+route);
    const result=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21aa"]).analyze();
    expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),route).toEqual([]);
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto("/pipeline");
  await expect(page.getByRole("link",{name:"Python and Kubernetes intern"})).toBeAttached();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("jobs marks listings new since the last visit and folds filters away on phones", async ({page})=>{
  const {data:{activeProfileId}}=await (await page.request.get("/api/workspace")).json() as {data:{activeProfileId:string}};
  // A visit that started and ended well before these listings were found.
  const old="2020-01-01T00:00:00.000Z";
  await page.addInitScript(([key,value])=>{ if(!sessionStorage.getItem("seeded")){ localStorage.setItem(key,value); sessionStorage.setItem("seeded","1"); } },
    [`shortlist.v1.jobs.lastVisit.${activeProfileId}`,JSON.stringify({visitStart:old,baseline:null,lastActive:old})] as const);
  await page.setViewportSize({width:390,height:844});
  await page.goto("/discovery");
  const toggle=page.getByRole("button",{name:/^Filters/});
  await expect(toggle).toHaveAttribute("aria-expanded","false");
  await expect(page.getByLabel("Type",{exact:true})).toBeHidden();
  await expect(page.getByLabel("Search",{exact:true})).toBeVisible();
  await expect(toggle).toHaveAccessibleName("Filters (1 active)");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded","true");
  await expect(page.getByLabel("Type",{exact:true})).toBeVisible();
  await page.getByLabel("Season").selectOption("");
  await expect(page.getByText(/new since your last visit$/)).toBeVisible();
  await expect(page.getByRole("list",{name:"Jobs"}).locator(".jb-new").first()).toContainText("New");
  await page.getByLabel("Show only new").check();
  await expect(page.getByRole("list",{name:"Jobs"})).toContainText("Python and Kubernetes intern");
  // Reloading within the same visit keeps the markers.
  await page.reload();
  await expect(page.getByText(/new since your last visit$/)).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const result=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21aa"]).analyze();
  expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  await page.setViewportSize({width:1440,height:900});
  await expect(toggle).toBeHidden();
  await expect(page.getByLabel("Type",{exact:true})).toBeVisible();
});

test("jobs apply in one click, hide what you don't want and watch companies, each with undo", async ({page})=>{
  const listing=(title:string,company:string,slug:string)=>page.request.post("/api/listings",{data:{title,company,location:"Remote",remote:true,opportunity:"internship",
    experience:null,description:"Python and SQL",url:`https://example.org/jobs/${slug}`,pay:null,postedAt:null}});
  for(const response of [await listing("Quant Intern","Quiet Mill","quiet-1"),await listing("Data Analyst Intern","Fable Labs Inc.","fable-1"),
    await listing("Data Intern","Fable Labs","fable-2")]) expect(response.status()).toBe(201);
  await page.addInitScript(()=>{ const opened:unknown[]=[]; Object.assign(window,{opened}); window.open=(...args:unknown[])=>{ opened.push(args); return null; }; });
  await page.goto("/discovery");
  await page.getByLabel("Season").selectOption("");
  const jobs=page.getByRole("list",{name:"Jobs"});
  const row=(title:string)=>jobs.getByRole("listitem").filter({has:page.getByRole("heading",{name:title})});
  const notice=page.locator(".jb-notice");
  await expect(row("Quant Intern")).toBeVisible();

  await row("Quant Intern").getByRole("button",{name:/^Apply to Quant Intern at Quiet Mill/}).click();
  await expect(notice).toContainText("Marked Applied at Quiet Mill.");
  expect(await page.evaluate(()=>(window as unknown as {opened:unknown[][]}).opened.map(args=>args[0]))).toEqual(["https://example.org/jobs/quiet-1"]);
  await expect(row("Quant Intern").getByRole("link",{name:"Applied"})).toBeVisible();
  await expect(row("Quant Intern").getByRole("button",{name:/^Apply/})).toHaveCount(0);
  await notice.getByRole("button",{name:"Undo"}).click();
  await expect(notice).toContainText("Removed “Quant Intern” from your applications.");
  await expect(row("Quant Intern").getByRole("button",{name:"Save",exact:true})).toBeVisible();

  // Undo after applying to a saved job returns it to Saved and leaves no Applied step in its history.
  const {data:{activeProfileId:profileId}}=await (await page.request.get("/api/workspace")).json() as {data:{activeProfileId:string}};
  await row("Quant Intern").getByRole("button",{name:"Save",exact:true}).click();
  await expect(row("Quant Intern").getByRole("link",{name:"Saved"})).toBeVisible();
  await row("Quant Intern").getByRole("button",{name:/^Apply to Quant Intern at Quiet Mill/}).click();
  await expect(row("Quant Intern").getByRole("link",{name:"Applied"})).toBeVisible();
  await notice.getByRole("button",{name:"Undo"}).click();
  await expect(notice).toContainText("Moved “Quant Intern” back to Saved.");
  await expect(row("Quant Intern").getByRole("link",{name:"Saved"})).toBeVisible();
  type Tracked={data:{listing:{title:string};history:{to:string}[]}[]};
  const tracked=(await (await page.request.get(`/api/applications?profileId=${profileId}`)).json() as Tracked).data.find(item=>item.listing.title==="Quant Intern")!;
  expect(tracked.history.map(t=>t.to)).toEqual(["Saved"]);
  // Score, skills, stage and two buttons wrap on a phone instead of widening the page.
  await page.setViewportSize({width:375,height:812});
  await expect(row("Quant Intern").getByRole("button",{name:/^Apply/})).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.setViewportSize({width:1440,height:900});

  await row("Data Analyst Intern").getByRole("button",{name:"Not interested in Data Analyst Intern at Fable Labs Inc."}).click();
  await expect(row("Data Analyst Intern")).toHaveCount(0);
  await expect(notice).toContainText("Hid “Data Analyst Intern”.");
  await notice.getByRole("button",{name:"Undo"}).click();
  await expect(row("Data Analyst Intern")).toBeVisible();

  await row("Data Intern").getByRole("button",{name:"Hide Fable Labs",exact:true}).click();
  await row("Data Intern").getByRole("button",{name:"Hide company"}).click();
  await expect(row("Data Intern")).toHaveCount(0);
  await expect(row("Data Analyst Intern")).toHaveCount(0);
  await expect(notice).toContainText("Hid all jobs from Fable Labs.");
  const {data:{activeProfileId}}=await (await page.request.get("/api/workspace")).json() as {data:{activeProfileId:string}};
  const hidden=await (await page.request.get(`/api/companies/hidden?profileId=${activeProfileId}`)).json() as {data:{companyKey:string}[]};
  expect(hidden.data.map(company=>company.companyKey)).toEqual(["fable labs"]);
  await notice.getByRole("button",{name:"Undo"}).click();
  await expect(row("Data Intern")).toBeVisible();
  await expect(row("Data Analyst Intern")).toBeVisible();

  type Saved={data:{preferences:Record<string,unknown>&{watchCompanies:string[]}}&Record<string,unknown>};
  const readProfile=async()=>(await (await page.request.get(`/api/profiles/${activeProfileId}`)).json() as Saved).data;
  const before=await readProfile();
  await row("Quant Intern").getByRole("button",{name:"Watch Quiet Mill"}).click();
  await expect(notice).toContainText("Watching Quiet Mill.");
  expect((await readProfile()).preferences.watchCompanies).toEqual([...before.preferences.watchCompanies,"Quiet Mill"]);
  await expect(row("Quant Intern").getByRole("button",{name:"Watch Quiet Mill"})).toHaveAttribute("aria-pressed","true");
  await expect(row("Quant Intern")).toContainText("Watching");
  await page.getByLabel("Watched companies only").check();
  await expect(jobs.getByRole("listitem").filter({has:page.getByRole("heading")})).toHaveCount(1);
  await page.getByLabel("Watched companies only").uncheck();
  await row("Data Intern").getByText("Resume check").click();
  const result=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21aa"]).analyze();
  expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  await row("Quant Intern").getByRole("button",{name:"Watch Quiet Mill"}).click();
  await expect(notice).toContainText("Stopped watching Quiet Mill.");
  // Watching changes only the watch list; nothing else in the profile may change.
  expect(await readProfile()).toEqual(before);
  expect((await page.request.post("/api/listings/00000000-0000-4000-8000-000000000000/apply",{data:{profileId:activeProfileId}})).status()).toBe(404);

  // A company hidden in Settings leaves Jobs and Today, and comes back when unhidden there.
  await page.goto("/settings");
  await page.getByLabel("Hide a company").fill("Quiet Mill LLC");
  await page.locator(".settings-hide-company").getByRole("button",{name:"Hide",exact:true}).click();
  await expect(page.getByRole("list",{name:"Hidden companies"})).toContainText("Quiet Mill LLC");
  await page.goto("/discovery");
  await expect(row("Data Intern")).toBeVisible();
  await expect(row("Quant Intern")).toHaveCount(0);
  const today=await (await page.request.get(`/api/today?profileId=${activeProfileId}`)).text();
  expect(today).not.toContain("Quant Intern");
  await page.goto("/settings");
  await page.getByRole("button",{name:"Unhide Quiet Mill LLC"}).click();
  await expect(page.getByText("Jobs at Quiet Mill LLC show again.")).toBeVisible();
  await page.goto("/discovery");
  await expect(row("Quant Intern")).toBeVisible();
});

test("the jobs resume check waits for profile skills and offers a retry", async ({page})=>{
  const created=await page.request.post("/api/listings",{data:{title:"Skills Check Intern",company:"Lumen Yard",location:"Remote",remote:true,opportunity:"internship",
    experience:null,description:"Python and SQL",url:"https://example.org/jobs/lumen-1",pay:null,postedAt:null}});
  expect(created.status()).toBe(201);
  let failures=1;
  await page.route(/\/api\/profiles\/[^/?]+$/,route=>{ if(route.request().method()==="GET"&&failures>0){ failures--; return route.fulfill({status:503,json:{error:{code:"unavailable",message:"Down"}}}); } return route.continue(); });
  await page.goto("/discovery");
  await page.getByLabel("Season").selectOption("");
  const job=page.getByRole("list",{name:"Jobs"}).getByRole("listitem").filter({has:page.getByRole("heading",{name:"Skills Check Intern"})});
  await job.getByText("Resume check").click();
  await expect(job.getByRole("alert")).toContainText("Couldn’t load your profile skills to compare.");
  await expect(job).not.toContainText("Add skills or upload a resume");
  await job.getByRole("button",{name:"Try again"}).click();
  await expect(job.getByRole("alert")).toHaveCount(0);
  // Once loaded, the check agrees with the skills label the server put on the same card.
  if(await job.getByText(/^\d+ of \d+ skills$/).count()) await expect(job.getByText(/^Resume check · \d+ of \d+ matched/)).toBeVisible();
  else await expect(job).toContainText("Add skills or upload a resume");
});

test("an open template editor blocks edits and duplicates that would discard it", async ({page})=>{
  await page.goto("/connections");
  const section=page.locator("#templates");
  await section.getByRole("button",{name:"New template"}).click();
  await expect(section.getByRole("button",{name:"New template"})).toBeDisabled();
  for(const button of await section.getByRole("button",{name:"Duplicate to edit"}).all()) await expect(button).toBeDisabled();
  await expect(section.locator("pre[aria-live]")).toHaveCount(0);
  await section.getByRole("button",{name:"Cancel"}).click();
  await expect(section.getByRole("button",{name:"Duplicate to edit"}).first()).toBeEnabled();
});

test("imported LinkedIn connections show on jobs and preset a referral message", async ({page})=>{
  const created=await page.request.post("/api/listings",{data:{title:"Platform Intern",company:"Orbit Works Inc.",location:"Remote",remote:true,opportunity:"internship",
    experience:null,description:"Python",url:"https://example.org/jobs/orbit-1",pay:null,postedAt:null}});
  expect(created.status()).toBe(201);
  const csv="Notes:\n\"When exporting your connection data, you may notice that some of the email addresses are missing.\"\n\n"
    +"First Name,Last Name,URL,Email Address,Company,Position,Connected On\n"
    +"Ada,Lovelace,https://www.linkedin.com/in/ada-example,,Orbit Works,Staff Engineer,15 Mar 2024\n"
    +"Grace,Hopper,https://www.linkedin.com/in/grace-example,,Orbit Works Cloud,Engineer,01 Feb 2023\n"
    +"No,Company,https://www.linkedin.com/in/none,,,,01 Jan 2023\n";
  const preview=await (await page.request.post("/api/contacts/import?preview=1",{data:{csv}})).json() as {data:{added:number}};
  expect(preview.data.added).toBe(2);
  expect((await (await page.request.get("/api/contacts?company=Orbit%20Works")).json() as {data:unknown[]}).data).toEqual([]);
  const imported=await (await page.request.post("/api/contacts/import",{data:{csv}})).json() as {data:{added:number;issues:{row:number}[]}};
  expect(imported.data.added).toBe(2);
  expect(imported.data.issues).toHaveLength(1);
  await page.goto("/discovery");
  await page.getByLabel("Season").selectOption("");
  const job=page.getByRole("list",{name:"Jobs"}).getByRole("listitem").filter({has:page.getByRole("heading",{name:"Platform Intern"})});
  await expect(job).toContainText("1 person you know");
  await job.getByRole("button",{name:"Save",exact:true}).click();
  await job.getByRole("link",{name:"Saved"}).click();
  await expect(page.getByRole("heading",{name:"People you know"})).toBeVisible();
  await expect(page.getByRole("list",{name:"People at Orbit Works Inc."})).toContainText("Ada Lovelace");
  await expect(page.getByRole("list",{name:"Possibly at Orbit Works Inc."})).toContainText("Grace Hopper");
  await page.getByRole("button",{name:"Ask Ada Lovelace for a referral for Platform Intern"}).click();
  await expect(page.getByLabel("Message",{exact:true})).toHaveValue(/Ada/);
  await expect(page.getByLabel("Message",{exact:true})).toHaveValue(/Platform Intern/);
  const scan=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21aa"]).analyze();
  expect(scan.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  expect((await page.request.delete("/api/contacts?source=linkedin")).status()).toBe(204);
  expect((await (await page.request.get("/api/contacts?company=Orbit%20Works")).json() as {data:unknown[]}).data).toEqual([]);
});
