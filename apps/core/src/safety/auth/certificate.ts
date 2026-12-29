// The certificate Core shows on the home network. No authority vouches for an address there, so Core makes its own, and
// the QR code tells the phone which key to expect: the pin, the SHA-256 of the public key. The key stays when the
// certificate is made anew, so a phone that knows the pin goes on trusting this computer and no other.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  webcrypto,
  X509Certificate,
} from "node:crypto";
import { readFile } from "node:fs/promises";
import { writePrivateFile } from "../../base/storage/home.ts";
import { homeNetworkFiles } from "../../base/storage/home-network.ts";

const DAY = 24 * 60 * 60 * 1000;
const LASTS = 3650 * DAY;
/** It is made anew when less than this is left. */
const ENOUGH = 365 * DAY;

const EC = { name: "ECDSA", namedCurve: "P-256" } as const;

export type Certificate = { key: string; cert: string; pin: string };

const pinOf = (cert: string): string =>
  createHash("sha256")
    .update(createPublicKey(cert).export({ type: "spki", format: "der" }))
    .digest("base64url");

async function read(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/** Whether the certificate is of this key and lasts long enough. */
function isGood(cert: string, key: string, now: number): boolean {
  try {
    const seen = new X509Certificate(cert);
    return (
      seen.checkPrivateKey(createPrivateKey(key)) &&
      seen.validToDate.getTime() - now > ENOUGH
    );
  } catch {
    return false;
  }
}

async function newKey(): Promise<string> {
  const { privateKey } = await webcrypto.subtle.generateKey(EC, true, [
    "sign",
    "verify",
  ]);
  const der = await webcrypto.subtle.exportKey("pkcs8", privateKey);
  return createPrivateKey({
    key: Buffer.from(der),
    format: "der",
    type: "pkcs8",
  })
    .export({ type: "pkcs8", format: "pem" })
    .toString();
}

async function newCertificate(key: string, now: number): Promise<string> {
  // Only here: they are large, and needed once in years.
  await import("reflect-metadata");
  const {
    BasicConstraintsExtension,
    cryptoProvider,
    X509CertificateGenerator,
  } = await import("@peculiar/x509");
  cryptoProvider.set(webcrypto as Crypto);
  const der = (type: "pkcs8" | "spki") =>
    type === "pkcs8"
      ? createPrivateKey(key).export({ type, format: "der" })
      : createPublicKey(key).export({ type, format: "der" });
  const keys = {
    privateKey: await webcrypto.subtle.importKey(
      "pkcs8",
      der("pkcs8"),
      EC,
      true,
      ["sign"],
    ),
    publicKey: await webcrypto.subtle.importKey("spki", der("spki"), EC, true, [
      "verify",
    ]),
  };
  const made = await X509CertificateGenerator.createSelfSigned({
    // A positive number, as the standard asks.
    serialNumber: `01${randomBytes(15).toString("hex")}`,
    name: "CN=Workstation",
    // The other device's clock may be behind.
    notBefore: new Date(now - DAY),
    notAfter: new Date(now + LASTS),
    signingAlgorithm: { ...EC, hash: "SHA-256" },
    keys,
    extensions: [new BasicConstraintsExtension(false, undefined, true)],
  });
  return `${made.toString("pem")}\n`;
}

/** The one of this machine folder, made when there is none. */
export async function homeCertificate(
  home: string,
  now = Date.now(),
): Promise<Certificate> {
  const files = homeNetworkFiles(home);
  let key = await read(files.key);
  if (key === undefined) {
    key = await newKey();
    await writePrivateFile(files.key, key);
  }
  let cert = await read(files.certificate);
  if (cert === undefined || !isGood(cert, key, now)) {
    cert = await newCertificate(key, now);
    await writePrivateFile(files.certificate, cert);
  }
  return { key, cert, pin: pinOf(cert) };
}
