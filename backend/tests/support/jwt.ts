import { bytesToBase64Url, type JwksDocument } from "../../src/crypto";

export async function generateRs256TestKeyAndJwt(claims: Record<string, unknown>): Promise<{
  jwks: JwksDocument;
  jwt: string;
}> {
  const pair = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;

  const pubJwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  const kid = "test-kid-1";
  const jwks: JwksDocument = { keys: [{ ...pubJwk, kid, alg: "RS256", use: "sig" }] };

  const enc = new TextEncoder();
  const headerB64 = bytesToBase64Url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT", kid })));
  const payloadB64 = bytesToBase64Url(enc.encode(JSON.stringify(claims)));
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, enc.encode(signingInput)),
  );
  return { jwks, jwt: `${signingInput}.${bytesToBase64Url(sig)}` };
}
