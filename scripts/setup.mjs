// Creates .env from .env.example without overwriting an existing file, then prints the next step.
// Plain Node with no dependencies, so it runs before `npm ci`.
import { constants, copyFileSync, existsSync, readFileSync } from "node:fs";
import { connect } from "node:net";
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

/** Whether something on this computer already answers on the port. @param {number} port @returns {Promise<boolean>} */
export function portInUse(port) {
  return new Promise(resolve => {
    const socket = connect({ port, host: "127.0.0.1" });
    const done = (/** @type {boolean} */ used) => { socket.destroy(); resolve(used); };
    socket.setTimeout(1000, () => done(false)).once("connect", () => done(true)).once("error", () => done(false));
  });
}

/** Warns before a long build rather than after it. @param {string} root @param {(line: string) => void} log */
export async function checkPort(root, log = console.log) {
  const env = join(root, ".env");
  const port = Number(existsSync(env) && /^SHORTLIST_PORT=(\d+)\s*$/m.exec(readFileSync(env, "utf8"))?.[1]) || 3000;
  if (!await portInUse(port)) return true;
  log("");
  log(`Port ${port} is already in use, by another app or a Shortlist that is already running.`);
  log(`  With Docker:  set SHORTLIST_PORT=${port + 1} in .env, then open http://127.0.0.1:${port + 1}`);
  log(`  With Node:    npm run dev -- --port ${port + 1}`);
  return false;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = join(fileURLToPath(import.meta.url), "..", "..");
  if (setup(root) === "missing-template") process.exitCode = 1;
  else await checkPort(root);
}
