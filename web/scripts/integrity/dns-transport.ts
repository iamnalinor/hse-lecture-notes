import { Buffer } from "node:buffer";
import { resolve4 } from "node:dns/promises";
import { connect as tcpConnect } from "node:net";
import { connect as tlsConnect } from "node:tls";

import { remainingMs, transportFailure } from "./retry.ts";
import { networkReason } from "./site-fetch.ts";

export async function resolveRecords(
  name: string,
  query: () => Promise<string[]>,
): Promise<string[]> {
  const ms = remainingMs(5000);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      query(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new DOMException("", "TimeoutError"));
        }, ms);
      }),
    ]);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code ?? "";
    if (/^(?:DNS_)?ENO(?:TFOUND|DATA)$/u.test(code)) {
      throw new Error(`DNS ${name} — ${code}`, { cause: error });
    }
    throw transportFailure(`DNS ${name} — ${networkReason(error)}`, error);
  } finally {
    clearTimeout(timer);
  }
}

export type DnsRecord = { name: string; type: number; ttl: number; data: string };
export type PeerCertificate = {
  fingerprint256: string;
  issuerOrganization: string | undefined;
  subjectAltName: string | undefined;
  authorized: boolean;
};
export type AuthoritativeAnswer = { aa: boolean; rcode: number; records: DnsRecord[] };
export function encodeQuery(id: number, name: string, type: number): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(id, 0);
  header.writeUInt16BE(1, 4);
  const labels = name
    .replace(/\.$/u, "")
    .split(".")
    .map((label) => Buffer.concat([Buffer.from([label.length]), Buffer.from(label, "ascii")]));
  const tail = Buffer.alloc(5);
  tail.writeUInt16BE(type, 1);
  tail.writeUInt16BE(1, 3);
  return Buffer.concat([header, ...labels, tail]);
}

function readLabel(message: Buffer, offset: number, length: number) {
  if (offset + 1 + length > message.length) {
    throw new RangeError("DNS label out of range");
  }
  return message.toString("ascii", offset + 1, offset + 1 + length).toLowerCase();
}
function readName(message: Buffer, start: number) {
  const labels: string[] = [];
  let offset = start;
  let next: null | number = null;
  for (let jumps = 0; ; ) {
    const length = message.readUInt8(offset);
    if ((length & 0xc0) === 0xc0) {
      if (++jumps > 32) {
        throw new RangeError("DNS name compression loop");
      }
      next ??= offset + 2;
      offset = ((length & 0x3f) << 8) | message.readUInt8(offset + 1);
    } else if (length === 0) {
      return { name: `${labels.join(".")}.`, next: next ?? offset + 1 };
    } else {
      labels.push(readLabel(message, offset, length));
      offset += 1 + length;
    }
  }
}

function readAnswer(message: Buffer, start: number) {
  const owner = readName(message, start);
  const offset = owner.next;
  const type = message.readUInt16BE(offset);
  const ttl = message.readUInt32BE(offset + 4);
  const length = message.readUInt16BE(offset + 8);
  const rdata = offset + 10;
  if (rdata + length > message.length) {
    throw new RangeError("DNS record out of range");
  }
  const raw = message.subarray(rdata, rdata + length);
  const address = type === 1 && length === 4 ? [...raw].join(".") : raw.toString("hex");
  const data = type === 5 ? readName(message, rdata).name : address;
  return { record: { name: owner.name, type, ttl, data }, next: rdata + length };
}
export function decodeResponse(message: Buffer, id: number): AuthoritativeAnswer {
  if (message.readUInt16BE(0) !== id) {
    throw new Error("DNS response ID mismatch");
  }
  const flags = message.readUInt16BE(2);
  const questions = message.readUInt16BE(4);
  const answers = message.readUInt16BE(6);
  let offset = 12;
  for (let index = 0; index < questions; index++) {
    offset = readName(message, offset).next + 4;
  }
  const records: DnsRecord[] = [];
  for (let index = 0; index < answers; index++) {
    const answer = readAnswer(message, offset);
    records.push(answer.record);
    offset = answer.next;
  }
  return { aa: (flags & 0x04_00) !== 0, rcode: flags & 0x00_0f, records };
}

async function queryTcp(server: string, name: string, type: number): Promise<AuthoritativeAnswer> {
  const id = crypto.getRandomValues(Buffer.alloc(2)).readUInt16BE(0);
  const query = encodeQuery(id, name, type);
  const ms = remainingMs(5000);
  const message = await new Promise<Buffer>((resolve, reject) => {
    const socket = tcpConnect({ host: server, port: 53 });
    let received = Buffer.alloc(0);
    const timer = setTimeout(() => socket.destroy(new DOMException("", "TimeoutError")), ms);
    socket.on("connect", () => {
      const length = Buffer.alloc(2);
      length.writeUInt16BE(query.length);
      socket.write(Buffer.concat([length, query]));
    });
    socket.on("data", (chunk: Buffer) => {
      received = Buffer.concat([received, chunk]);
      if (!(received.length >= 2 && received.length >= 2 + received.readUInt16BE(0))) {
        return;
      }

      resolve(received.subarray(2, 2 + received.readUInt16BE(0)));
      socket.end();
    });
    socket.on("error", reject);
    socket.on("close", () => {
      clearTimeout(timer);
      reject(new Error("DNS connection closed"));
    });
  });
  return decodeResponse(message, id);
}

export async function authoritative(
  nameserver: string,
  name: string,
  type: number,
): Promise<AuthoritativeAnswer> {
  const [address] = await resolveRecords(nameserver, async () => await resolve4(nameserver));
  if (address === undefined || address === "") {
    throw new Error(`no address for ${nameserver}`);
  }
  return await queryTcp(address, name, type);
}

export async function certificate(address: string, servername: string): Promise<PeerCertificate> {
  const ms = remainingMs(10_000);
  return await new Promise<PeerCertificate>((resolve, reject) => {
    const socket = tlsConnect(
      {
        host: address,
        port: 443,
        servername,
        ALPNProtocols: ["http/1.1"],
        rejectUnauthorized: false,
      },
      () => {
        const peer: Partial<ReturnType<typeof socket.getPeerCertificate>> =
          socket.getPeerCertificate();
        const issuer = peer.issuer?.O;
        resolve({
          fingerprint256: peer.fingerprint256 ?? "",
          issuerOrganization: Array.isArray(issuer) ? issuer.join(", ") : issuer,
          subjectAltName: peer.subjectaltname,
          authorized: socket.authorized,
        });
        socket.end();
      },
    );
    const timer = setTimeout(() => socket.destroy(new DOMException("", "TimeoutError")), ms);
    socket.on("close", () => {
      clearTimeout(timer);
      reject(new Error("TLS connection closed"));
    });
    socket.on("error", reject);
  });
}
