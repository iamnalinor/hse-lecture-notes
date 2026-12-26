import { describe, expect, test } from "bun:test";

import { normalizeIpAddress } from "../../src/http/ip-address";

describe("IP address", () => {
  test("IPv6 /64 normalization", () => {
    // eslint-disable-next-line sonarjs/no-hardcoded-ip -- the address form is what is under test
    expect(normalizeIpAddress("2001:db8:abcd:12::42")).toBe("2001:0db8:abcd:0012::/64");
    // eslint-disable-next-line sonarjs/no-hardcoded-ip -- the address form is what is under test
    expect(normalizeIpAddress("1.2.3.4")).toBe("1.2.3.4");
  });
});
