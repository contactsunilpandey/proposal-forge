import { expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./password";

it("hashes passwords with a unique salt and verifies without storing plaintext", async () => {
  const first = await hashPassword("correct horse battery staple");
  const second = await hashPassword("correct horse battery staple");
  expect(first).not.toBe(second);
  expect(first).not.toContain("correct horse");
  await expect(verifyPassword("correct horse battery staple", first)).resolves.toBe(true);
  await expect(verifyPassword("incorrect password", first)).resolves.toBe(false);
});
