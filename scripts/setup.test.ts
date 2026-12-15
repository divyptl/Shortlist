import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createServer, type AddressInfo } from "node:net";
import { checkPort, setup } from "./setup.mjs";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function folder() {
  const dir = mkdtempSync(join(tmpdir(), "shortlist-setup-"));
  dirs.push(dir);
  return dir;
}

it("creates .env from the template once and never overwrites it", () => {
  const dir = folder(), lines: string[] = [];
  writeFileSync(join(dir, ".env.example"), "MAIL_FROM=\n");
  expect(setup(dir, line => lines.push(line))).toBe("created");
  expect(readFileSync(join(dir, ".env"), "utf8")).toBe("MAIL_FROM=\n");
  expect(lines.join("\n")).toContain("docker compose up --build -d");
  writeFileSync(join(dir, ".env"), "MAIL_FROM=kept@example.com\n");
  expect(setup(dir, () => undefined)).toBe("kept");
  expect(readFileSync(join(dir, ".env"), "utf8")).toBe("MAIL_FROM=kept@example.com\n");
});

it("warns when the chosen port is taken", async () => {
  const server = createServer();
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo, dir = folder(), lines: string[] = [];
  writeFileSync(join(dir, ".env"), `SHORTLIST_PORT=${port}\n`);
  expect(await checkPort(dir, line => lines.push(line))).toBe(false);
  expect(lines.join("\n")).toContain(`SHORTLIST_PORT=${port + 1}`);
  await new Promise(resolve => server.close(resolve));
  expect(await checkPort(dir, () => undefined)).toBe(true);
});

it("explains a missing template", () => {
  const lines: string[] = [];
  expect(setup(folder(), line => lines.push(line))).toBe("missing-template");
  expect(lines[0]).toContain("Run this from the shortlist-tracker folder");
});
