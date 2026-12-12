import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { Stage } from "../src/contracts/types";

test("onboard, track each stage and receive the test email", async ({page})=>{
  await page.goto("/");
  await page.getByLabel("Internship",{exact:true}).check();
  await page.getByRole("button",{name:"Continue",exact:true}).click();
  await page.getByRole("button",{name:"Continue",exact:true}).click();
  await page.getByLabel("Notification email").fill("research@example.test");
  await page.getByRole("button",{name:"Create profile",exact:true}).click();
  await expect(page).toHaveURL(/\/pipeline$/);
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Role",{exact:true}).fill("Software engineering intern");
  await dialog.getByLabel("Company",{exact:true}).fill("Mallow Observatory");
  await dialog.getByRole("button",{name:"Add application",exact:true}).click();
  await page.getByRole("link",{name:"Software engineering intern"}).first().click();
  for (const stage of Stage.options.slice(1)) {
    await page.getByRole("combobox",{name:"Application stage"}).click();
    await page.getByRole("option",{name:stage,exact:true}).click();
    await expect(page.getByText("Moved to "+stage+".",{exact:true})).toBeVisible();
  }
  await page.goto("/settings");
  await page.getByRole("button",{name:"Send test",exact:true}).click();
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
  await expect(page.getByRole("link",{name:"Software engineering intern"})).toBeAttached();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
