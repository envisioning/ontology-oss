import { execFileSync } from "node:child_process";
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
  sign,
  verify,
} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resolveHomeDir } from "./paths.js";

/**
 * The keys that sign lines of the audit log (decision 0014). A private key stays in `<home>/keys` on the
 * machine that made it. Only the public half goes into a log.
 */

export type SignerKind = "person" | "agent";

export const SIGNER_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** So that a signature made for another purpose is never a signature on a line */
const PREFIX = "signals-ontology audit line v1\n";
const MIN_PASSPHRASE = 8;

/** The home folder of a repo in `<home>/orgs/`, or null for a repo anywhere else */
export function homeOfRepo(repoDir: string): string | null {
  const orgs = path.dirname(path.resolve(repoDir));
  return path.basename(orgs) === "orgs" ? path.dirname(orgs) : null;
}

export const keysDirOf = (repoDir: string) =>
  path.join(homeOfRepo(repoDir) ?? resolveHomeDir(), "keys");

function keyFile(keysDir: string, id: string, ext: "pem" | "pub"): string {
  if (!SIGNER_ID.test(id))
    throw new Error(`"${id}" is not a signer id. Use small letters, digits and hyphens.`);
  return path.join(keysDir, `${id}.${ext}`);
}

const encodePublic = (key: KeyObject) =>
  key.export({ type: "spki", format: "der" }).toString("base64");

/** The key behind its text form, or null when the text is not one ed25519 public key */
export function parsePublicKey(text: string): KeyObject | null {
  try {
    const key = createPublicKey({ key: Buffer.from(text, "base64"), format: "der", type: "spki" });
    // One key has one spelling, so the register can see that a key is used twice.
    return key.asymmetricKeyType === "ed25519" && encodePublic(key) === text ? key : null;
  } catch {
    return null;
  }
}

/** Reads one line from the terminal and does not show it. An agent without a terminal gets an error. */
function readFromTerminal(prompt: string): string {
  let tty: number;
  try {
    tty = fs.openSync("/dev/tty", "r+");
  } catch {
    throw new Error("The key of a person needs a passphrase, and there is no terminal to type it.");
  }
  const stty = (...args: string[]) =>
    execFileSync("stty", args, { stdio: [tty, "pipe", "ignore"], encoding: "utf8" }).trim();
  let before: string | undefined;
  try {
    before = stty("-g");
    stty("-echo", "-icanon", "-isig", "min", "1", "time", "0");
    fs.writeSync(tty, prompt);
    const typed: number[] = [];
    const byte = Buffer.alloc(1);
    while (fs.readSync(tty, byte, 0, 1, null) === 1) {
      const code = byte[0] as number;
      if (code === 10 || code === 13) break;
      if (code === 3 || code === 4) throw new Error("Stopped. Nothing was signed.");
      if (code === 127 || code === 8) typed.pop();
      else typed.push(code);
    }
    return Buffer.from(typed).toString("utf8");
  } finally {
    if (before) stty(before);
    fs.writeSync(tty, "\n");
    fs.closeSync(tty);
  }
}

let readPassphrase: (prompt: string) => string = readFromTerminal;
/** For tests, which have no terminal */
export function setPassphraseReader(reader: ((prompt: string) => string) | null): void {
  readPassphrase = reader ?? readFromTerminal;
  opened.clear();
}

/** Keys that this process has opened, so a passphrase is typed one time */
const opened = new Map<string, KeyObject>();

/** Makes a key on this machine and returns the public half. It never replaces a key. */
export function createSignerKey(keysDir: string, id: string, kind: SignerKind): string {
  const pem = keyFile(keysDir, id, "pem");
  const pub = keyFile(keysDir, id, "pub");
  if (fs.existsSync(pem) || fs.existsSync(pub))
    throw new Error(`There is a key "${id}" in ${keysDir} already.`);
  let passphrase: string | undefined;
  if (kind === "person") {
    passphrase = readPassphrase(`Passphrase for the new key "${id}": `);
    if (passphrase.length < MIN_PASSPHRASE)
      throw new Error(`The passphrase needs ${MIN_PASSPHRASE} characters or more.`);
    if (readPassphrase("Type it again: ") !== passphrase)
      throw new Error("The two passphrases are not the same.");
  }
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const text = privateKey.export({
    type: "pkcs8",
    format: "pem",
    ...(passphrase ? { cipher: "aes-256-cbc", passphrase } : {}),
  });
  fs.mkdirSync(keysDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(pem, text, { mode: 0o600, flag: "wx" });
  fs.writeFileSync(pub, `${encodePublic(publicKey)}\n`, { flag: "wx" });
  return encodePublic(publicKey);
}

/** The public half of a key on this machine, or null when its private half is not here */
export function localPublicKey(keysDir: string, id: string): string | null {
  const pub = keyFile(keysDir, id, "pub");
  if (!fs.existsSync(pub) || !fs.existsSync(keyFile(keysDir, id, "pem"))) return null;
  return fs.readFileSync(pub, "utf8").trim();
}

/** Opens a private key of this machine. The key of a person asks for its passphrase. */
export function openSignerKey(keysDir: string, id: string): KeyObject {
  const file = keyFile(keysDir, id, "pem");
  const known = opened.get(file);
  if (known) return known;
  if (!fs.existsSync(file))
    throw new Error(`No private key for "${id}" in ${keysDir}. Run "signer keygen ${id}" first.`);
  if (process.platform !== "win32" && fs.statSync(file).mode & 0o077)
    throw new Error(`Other users can read ${file}. Set its mode to 600, or make a new key.`);
  const pem = fs.readFileSync(file, "utf8");
  const locked = pem.includes("ENCRYPTED");
  const passphrase = locked ? readPassphrase(`Passphrase for the key "${id}": `) : undefined;
  let key: KeyObject;
  try {
    key = createPrivateKey({ key: pem, passphrase });
  } catch {
    throw new Error(
      locked ? `Wrong passphrase for the key "${id}".` : `The key ${file} cannot be read.`,
    );
  }
  if (encodePublic(createPublicKey(key)) !== localPublicKey(keysDir, id))
    throw new Error(`The two halves of the key "${id}" do not belong together.`);
  opened.set(file, key);
  return key;
}

export const signText = (key: KeyObject, text: string) =>
  sign(null, Buffer.from(PREFIX + text), key).toString("base64");

export const verifyText = (key: KeyObject, text: string, sig: string) =>
  verify(null, Buffer.from(PREFIX + text), key, Buffer.from(sig, "base64"));
