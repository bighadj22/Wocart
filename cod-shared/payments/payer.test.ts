import { describe, expect, it } from "vitest";
import { UNKNOWN_PAYER, customerEmailFrom, payerFrom, storedPayer } from "./payer";

describe("who paid, from what a provider answers", () => {
  it("is tidied: one space, a small-letter email, a phone as orders keep them", () => {
    expect(payerFrom({ name: "  Amel \n Kaci ", email: " Amel@Example.COM ", phone: "+213 551 23 45 67" })).toEqual({ name: "Amel Kaci", email: "amel@example.com", phone: "0551234567" });
  });

  it("keeps a landline and a foreign number as they were typed", () => {
    expect(payerFrom({ phone: "021 23 45 67" }).phone).toBe("021 23 45 67");
    expect(payerFrom({ phone: "+33612345678" }).phone).toBe("+33612345678");
  });

  it.each([[{}], [{ name: "", email: "not an email", phone: "call me" }], [{ name: 12, email: ["a@b.dz"], phone: null }], [{ name: "\u202e\u200f", email: "a@b", phone: "<b>1</b>" }]])("leaves out what does not read as one: %j", (said) => {
    expect(payerFrom(said)).toEqual(UNKNOWN_PAYER);
  });

  it("cuts a name that never ends, and refuses such an email", () => {
    expect(payerFrom({ name: "a".repeat(5000) }).name).toHaveLength(100);
    expect(payerFrom({ email: `${"a".repeat(400)}@example.com` }).email).toBeNull();
  });

  it("shows nothing when it was read and nobody is known", () => {
    expect(storedPayer(null)).toBeNull();
    expect(storedPayer(JSON.stringify(UNKNOWN_PAYER))).toBeNull();
    expect(storedPayer(JSON.stringify({ ...UNKNOWN_PAYER, email: "a@b.dz" }))).toEqual({ name: null, email: "a@b.dz", phone: null });
  });

  it("gives the customer an email only when the payer has the customer's phone", () => {
    const payer = { name: "Amel", email: "amel@example.com", phone: "0551234567" };
    expect(customerEmailFrom(payer, "+213551234567")).toBe("amel@example.com");
    expect(customerEmailFrom(payer, "0661234567")).toBeNull();
    expect(customerEmailFrom({ ...payer, phone: null }, "0551234567")).toBeNull();
    expect(customerEmailFrom(null, "0551234567")).toBeNull();
  });
});
