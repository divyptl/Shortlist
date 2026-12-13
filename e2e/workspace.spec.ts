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
