import { describe, expect, it } from "vitest"
import { isEnrollmentFullyPaid } from "@/lib/cohort-access"

describe("isEnrollmentFullyPaid", () => {
  it("is true once the full amount is paid", () => {
    expect(
      isEnrollmentFullyPaid({ amountPaidKobo: 1_560_000, totalDueKobo: 1_560_000 }),
    ).toBe(true)
    expect(
      isEnrollmentFullyPaid({ amountPaidKobo: 1_600_000, totalDueKobo: 1_560_000 }),
    ).toBe(true)
  })

  it("is false while a balance remains", () => {
    expect(
      isEnrollmentFullyPaid({ amountPaidKobo: 780_000, totalDueKobo: 1_560_000 }),
    ).toBe(false)
  })

  it("is false when nothing is due (not a real paid enrollment)", () => {
    expect(isEnrollmentFullyPaid({ amountPaidKobo: 0, totalDueKobo: 0 })).toBe(
      false,
    )
  })
})
