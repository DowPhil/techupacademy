import { describe, expect, it } from "vitest"
import { checkManualAmount, isManualMethod } from "@/lib/manual-payments"

describe("checkManualAmount", () => {
  it("accepts a full payment and leaves no balance", () => {
    expect(
      checkManualAmount({
        amountKobo: 3_000_000,
        totalDueKobo: 3_000_000,
        alreadyPaidKobo: 0,
      }),
    ).toEqual({ ok: true, balanceAfterKobo: 0 })
  })

  it("accepts a partial payment and reports what is left", () => {
    expect(
      checkManualAmount({
        amountKobo: 1_000_000,
        totalDueKobo: 3_000_000,
        alreadyPaidKobo: 1_500_000,
      }),
    ).toEqual({ ok: true, balanceAfterKobo: 500_000 })
  })

  it("rejects paying more than the balance", () => {
    const result = checkManualAmount({
      amountKobo: 2_000_000,
      totalDueKobo: 3_000_000,
      alreadyPaidKobo: 1_500_000,
    })
    expect(result.ok).toBe(false)
  })

  it("rejects students who already paid in full", () => {
    const result = checkManualAmount({
      amountKobo: 100,
      totalDueKobo: 1_560_000,
      alreadyPaidKobo: 1_560_000,
    })
    expect(result).toEqual({
      ok: false,
      error: "This student has already paid in full.",
    })
  })

  it("rejects zero or missing amounts", () => {
    expect(
      checkManualAmount({ amountKobo: 0, totalDueKobo: 100, alreadyPaidKobo: 0 })
        .ok,
    ).toBe(false)
    expect(
      checkManualAmount({ amountKobo: 100, totalDueKobo: 0, alreadyPaidKobo: 0 })
        .ok,
    ).toBe(false)
  })
})

describe("isManualMethod", () => {
  it("only allows offline methods", () => {
    expect(isManualMethod("bank_transfer")).toBe(true)
    expect(isManualMethod("cash")).toBe(true)
    expect(isManualMethod("paystack")).toBe(false)
    expect(isManualMethod(null)).toBe(false)
  })
})
