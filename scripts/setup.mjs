// Creates .env from .env.example without overwriting an existing file, then prints the next step.
// Plain Node with no dependencies, so it runs before `npm ci`.
import { constants, copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** @param {string} root @param {(line: string) => void} log @returns {"created" | "kept" | "missing-template"} */
export function setup(root, log = console.log) {
  const env = join(root, ".env"), template = join(root, ".env.example");
  let outcome;
  if (existsSync(env)) {
    outcome = "kept";
    log(".env already exists. Leaving it unchanged.");
  } else if (!existsSync(template)) {
    log("Could not find .env.example. Run this from the shortlist-tracker folder.");
    return "missing-template";
  } else {
    try {
      copyFileSync(template, env, constants.COPYFILE_EXCL);
      outcome = "created";
      log("Created .env from .env.example. Every setting in it is optional.");
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") {
        outcome = "kept";
        log(".env already exists. Leaving it unchanged.");
      } else throw error;
    }
  }
  log("");
  log("Next step: start Shortlist.");
  log("  With Docker:  docker compose up --build -d");
  log("  With Node:    npm ci, then npm run dev");
  log("Then open http://127.0.0.1:3000");
  log("To send email, fill in the mail settings in .env (see \"Set up Gmail\" in README.md) and restart.");
  return outcome;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (setup(join(fileURLToPath(import.meta.url), "..", "..")) === "missing-template") process.exitCode = 1;
}
