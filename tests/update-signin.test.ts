import { describe, expect, it } from "vitest";
import { updateOrSignIn } from "../src/session";

describe("the update check after the sign-in expires", () => {
  it("is fine when the update check works", async () => {
    expect(await updateOrSignIn(async () => undefined, async () => true)).toBe("ok");
  });
  it("asks to sign in again when the check failed on the sign-in redirect", async () => {
    expect(await updateOrSignIn(async () => { throw new TypeError("redirect"); }, async () => true)).toBe("signin");
  });
  it("stays quiet when the check failed for another reason, such as being offline", async () => {
    expect(await updateOrSignIn(async () => { throw new TypeError("offline"); }, async () => false)).toBe("failed");
  });
  it("stays quiet when the sign-in probe itself fails", async () => {
    expect(await updateOrSignIn(async () => { throw new Error("x"); }, async () => { throw new Error("y"); })).toBe("failed");
  });
});
