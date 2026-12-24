import { describe, expect, test } from "bun:test";

import { decryptJsonAesGcm, encryptJsonAesGcm } from "../src/crypto";
import { normalizeIpAddress } from "../src/http/ip-address";

describe("crypto", () => {
  test("AES-GCM encrypt/decrypt and IPv6 /64 normalization", async () => {
    const encrypted = await encryptJsonAesGcm("secret-key", {
      accessToken: "abc",
      refreshToken: "rt",
    });
    const decrypted = await decryptJsonAesGcm<{ accessToken: string; refreshToken: string }>(
      "secret-key",
      encrypted,
    );
    expect(decrypted).toEqual({ accessToken: "abc", refreshToken: "rt" });
    // eslint-disable-next-line sonarjs/no-hardcoded-ip -- the address form is what is under test
    expect(normalizeIpAddress("2001:db8:abcd:12::42")).toBe("2001:0db8:abcd:0012::/64");
    // eslint-disable-next-line sonarjs/no-hardcoded-ip -- the address form is what is under test
    expect(normalizeIpAddress("1.2.3.4")).toBe("1.2.3.4");
  });
});
