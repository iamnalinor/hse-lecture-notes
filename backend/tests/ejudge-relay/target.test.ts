import { expect, test } from "bun:test";

import { relayTarget } from "../../src/ejudge-relay/target";

const base = "https://api.test/v1/ejudge/ws/";
const targets = "contest.solutions:443, invalid host:443, LOCALHOST:8080";

test("the configured endpoint supplies both the socket hostname and the port", () => {
  expect(relayTarget(new URL(`${base}CONTEST.SOLUTIONS:443`), targets)).toEqual({
    hostname: "contest.solutions",
    port: 443,
  });
  expect(relayTarget(new URL(`${base}localhost:8080`), targets)).toEqual({
    hostname: "localhost",
    port: 8080,
  });
});

test("only a single clean authority in the configured list can be dialled", () => {
  for (const suffix of [
    "",
    "forbidden:443",
    "contest.solutions:80",
    "contest.solutions.:443",
    "contest.solutions:0443",
    "contest.solutions:443/",
    "old-allowance/contest.solutions:443",
    "contest.solutions:443?token=x",
    "contest.solutions:443?",
    "contest.solutions:443#fragment",
    "contest%2esolutions:443",
    "%63ontest.solutions:443",
    "contest.solutions:443%2F",
    "contest.solutions:443@forbidden:443",
  ]) {
    expect(relayTarget(new URL(base + suffix), targets)).toBeNull();
  }
});

test("invalid addresses are refused even when copied into configuration", () => {
  for (const entry of [
    "127.0.0.1:443",
    "127.1:443",
    "0x7f000001:443",
    "[::1]:443",
    "2130706433:443",
    "example.test:0",
    "example.test:",
    "example.test:65536",
    "user@example.test:443",
    "*.test:443",
    "example.test.:443",
    "x..test:80",
    "-x.test:80",
    "foo:80/bar:443",
  ]) {
    expect(relayTarget(new URL(base + entry), entry)).toBeUndefined();
  }
  expect(relayTarget(new URL(`${base}localhost:8080`))).toBeUndefined();
});
