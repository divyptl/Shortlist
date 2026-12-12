import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { Stage } from "../src/contracts/types";

test("onboard, track each stage and receive the test email", async ({page})=>{
  await page.goto("/");
  await page.getByLabel("Internship",{exact:true}).check();
  await page.getByRole("button",{name:"Continue",exact:true}).click();
  await page.getByLabel("Search countries").fill("India");
  await page.getByLabel("India",{exact:true}).check();
  await page.getByLabel("Skills",{exact:true}).fill("Python\nSQL");
  await page.getByLabel("Expected graduation year").fill("2027");
  await page.getByRole("button",{name:"Continue",exact:true}).click();
  await page.getByLabel("Notification email").fill("research@example.test");
  await page.getByRole("button",{name:"Create profile",exact:true}).click();
  await expect(page).toHaveURL(/\/discovery$/);
  await expect(page.getByText(/First sync finished/)).toBeVisible();
  await expect(page.getByRole("listitem").filter({hasText:"Remotive"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Open Job sources"})).toBeVisible();
  await page.goto("/pipeline");
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Role",{exact:true}).fill("Python and Kubernetes intern");
  await dialog.getByLabel("Company",{exact:true}).fill("Mallow Observatory");
  await dialog.getByRole("button",{name:"Add application",exact:true}).click();
  await page.getByRole("link",{name:"Python and Kubernetes intern"}).first().click();
  await expect(page.getByText("You meet 1 of 2 requirements",{exact:true})).toBeVisible();
  await expect(page.getByText("Kubernetes",{exact:true})).toBeVisible();
  for (const stage of Stage.options.slice(1)) {
    await page.getByRole("combobox",{name:"Application stage"}).click();
    await page.getByRole("option",{name:stage,exact:true}).click();
    await expect(page.getByText("Moved to "+stage+".",{exact:true})).toBeVisible();
  }
  await page.goto("/discovery");
  const score = page.locator("article details summary").filter({hasText:"Fits your preferences"});
  await score.click();
  await expect(page.getByText("You meet 1 of 2 requirements",{exact:true})).toBeVisible();
  await page.getByLabel("Fully meets requirements").check();
  await expect(page.getByText("No fully matching skill sets",{exact:true})).toBeVisible();
  await page.goto("/settings");
  await page.getByLabel("Paste a careers URL").fill("https://jobs.eu.lever.co/example");
  await expect(page.getByLabel("Company site")).toHaveValue("example");
  await page.getByLabel("Boards, one per line").fill("jobs.ashbyhq.com/linear\nlever:palantir\nnot a board!");
  await page.getByRole("button",{name:"Preview",exact:true}).click();
  await expect(page.getByRole("table",{name:"Board preview"}).getByRole("row")).toHaveCount(4);
  await expect(page.getByRole("button",{name:"Add 2 boards",exact:true})).toBeEnabled();
  await expect(page.getByLabel("Mail status")).toContainText("Ready");
  await page.getByRole("button",{name:"Send test",exact:true}).click();
  await expect(page.getByText("Accepted by 127.0.0.1 for research@example.test. Check inbox and spam.",{exact:true})).toBeVisible();
  await expect.poll(()=>{try{return readFileSync("test-results/received.eml","utf8");}catch{return "";}}).toContain("Subject: Shortlist test email");
  const email=readFileSync("test-results/received.eml","utf8");
  for(const text of ["research@example.test","text/plain","text/html"]) expect(email).toContain(text);
  for(const route of ["pipeline","discovery","dashboard","settings"]) {
    await page.goto("/"+route);
    const result=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21aa"]).analyze();
    expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),route).toEqual([]);
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto("/pipeline");
  await expect(page.getByRole("link",{name:"Python and Kubernetes intern"})).toBeAttached();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
