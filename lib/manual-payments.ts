import {
  downgradeIfNoPaidEnrollment,
  markPaymentSuccess,
} from "@/lib/cohort-access"
import { db } from "@/lib/db"
import { notifyUser } from "@/lib/notifications"
import { sendManualPaymentReceiptEmail } from "@/lib/payment-emails"

export const MANUAL_PAYMENT_METHODS = ["bank_transfer", "cash", "other"] as const
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number]

export const MANUAL_METHOD_LABELS: Record<string, string> = {
  bank_transfer: "Bank transfer",
  cash: "Cash",
  other: "Other",
  paystack: "Paystack",
}

export function isManualMethod(value: unknown): value is ManualPaymentMethod {
  return (
    typeof value === "string" &&
    (MANUAL_PAYMENT_METHODS as readonly string[]).includes(value)
  )
}

type Result<T> =
  | ({ ok: true } & T)
  | { ok: false; error: string; status: number }

function fail(error: string, status = 400) {
  return { ok: false as const, error, status }
}

/**
 * Validates an offline payment against the student's balance.
 * Pure so it can be unit tested.
 */
export function checkManualAmount(options: {
  amountKobo: number
  totalDueKobo: number
  alreadyPaidKobo: number
}): { ok: true; balanceAfterKobo: number } | { ok: false; error: string } {
  const { amountKobo, totalDueKobo, alreadyPaidKobo } = options
  if (!Number.isInteger(totalDueKobo) || totalDueKobo <= 0) {
    return { ok: false, error: "Enter the total the student owes." }
  }
  if (!Number.isInteger(amountKobo) || amountKobo <= 0) {
    return { ok: false, error: "Enter the amount received." }
  }
  const balance = totalDueKobo - alreadyPaidKobo
  if (balance <= 0) {
    return { ok: false, error: "This student has already paid in full." }
  }
  if (amountKobo > balance) {
    return {
      ok: false,
      error:
        "Amount is more than the outstanding balance. Raise the total due if the price changed.",
    }
  }
  return { ok: true, balanceAfterKobo: balance - amountKobo }
}

export async function recordManualPayment(input: {
  adminId: string
  userId: string
  cohortId: string
  track: string
  amountKobo: number
  totalDueKobo?: number | null
  method: ManualPaymentMethod
  note?: string | null
}): Promise<Result<{ paymentId: string; balanceAfterKobo: number }>> {
  const user = await db.user.findUnique({
    where: { id: input.userId },
    select: { id: true, role: true, email: true, name: true, track: true },
  })
  if (!user || user.role !== "student") return fail("Student not found.", 404)

  const cohort = await db.cohort.findUnique({ where: { id: input.cohortId } })
  if (!cohort) return fail("Cohort not found.", 404)
  if (!cohort.tracks.includes(input.track)) {
    return fail("That track is not offered in this cohort.")
  }

  const existing = await db.cohortEnrollment.findUnique({
    where: { userId_cohortId: { userId: user.id, cohortId: cohort.id } },
    include: { installments: { orderBy: { index: "asc" } } },
  })
  const scholarship = existing
    ? null
    : await db.scholarshipApplication.findFirst({
        where: {
          cohortId: cohort.id,
          status: "awarded",
          OR: [{ userId: user.id }, { email: user.email }],
        },
        orderBy: { createdAt: "desc" },
      })

  const totalDueKobo =
    input.totalDueKobo ??
    existing?.totalDueKobo ??
    scholarship?.amountDueKobo ??
    cohort.priceKobo
  const alreadyPaidKobo = existing?.amountPaidKobo ?? 0

  const check = checkManualAmount({
    amountKobo: input.amountKobo,
    totalDueKobo,
    alreadyPaidKobo,
  })
  if (!check.ok) return fail(check.error)

  const enrollment = existing
    ? await db.cohortEnrollment.update({
        where: { id: existing.id },
        data: { track: input.track, totalDueKobo },
      })
    : await db.cohortEnrollment.create({
        data: {
          userId: user.id,
          cohortId: cohort.id,
          track: input.track,
          paymentType: scholarship
            ? "scholarship"
            : input.amountKobo >= totalDueKobo
              ? "full"
              : "installment",
          status: "active",
          scholarshipApplicationId: scholarship?.id ?? null,
          totalDueKobo,
          amountPaidKobo: 0,
        },
      })

  // If the money covers the next open installment, mark that one paid.
  const nextPart = existing?.installments.find(
    (part) => part.status === "pending" || part.status === "overdue",
  )
  const installmentId =
    nextPart && input.amountKobo >= nextPart.amountKobo ? nextPart.id : null

  const reference = `manual_${cohort.id.slice(-6)}_${user.id.slice(-6)}_${Date.now()}`
  const note = input.note?.trim() || null
  await db.payment.create({
    data: {
      userId: user.id,
      cohortId: cohort.id,
      enrollmentId: enrollment.id,
      installmentId,
      kind: "manual",
      method: input.method,
      note,
      recordedById: input.adminId,
      amount: input.amountKobo,
      currency: "NGN",
      paystackReference: reference,
      status: "pending",
    },
  })

  const confirmed = await markPaymentSuccess(reference)
  if (!confirmed.ok) return fail(confirmed.error, 500)

  if (user.track !== input.track) {
    await db.user.update({ where: { id: user.id }, data: { track: input.track } })
  }

  await sendManualPaymentReceiptEmail({
    to: user.email,
    fullName: user.name,
    cohortName: cohort.name,
    amountKobo: input.amountKobo,
    balanceKobo: check.balanceAfterKobo,
    methodLabel: MANUAL_METHOD_LABELS[input.method] ?? "Offline",
  }).catch(() => undefined)

  return {
    ok: true,
    paymentId: confirmed.payment.id,
    balanceAfterKobo: check.balanceAfterKobo,
  }
}

/** Undo an offline payment recorded by mistake. Paystack payments can't be reversed here. */
export async function reverseManualPayment(input: {
  adminId: string
  paymentId: string
}): Promise<Result<{ accessRemoved: boolean }>> {
  const payment = await db.payment.findUnique({ where: { id: input.paymentId } })
  if (!payment) return fail("Payment not found.", 404)
  if (!isManualMethod(payment.method)) {
    return fail("Only offline payments can be reversed here.")
  }
  if (payment.status !== "success") {
    return fail("Only successful payments can be reversed.")
  }

  await db.payment.update({
    where: { id: payment.id },
    data: {
      status: "reversed",
      reversedAt: new Date(),
      reversedById: input.adminId,
    },
  })

  let accessRemoved = false
  const enrollment = payment.enrollmentId
    ? await db.cohortEnrollment.findUnique({
        where: { id: payment.enrollmentId },
      })
    : null

  if (enrollment) {
    const amountPaidKobo = Math.max(0, enrollment.amountPaidKobo - payment.amount)
    await db.cohortEnrollment.update({
      where: { id: enrollment.id },
      data: {
        amountPaidKobo,
        ...(amountPaidKobo === 0 ? { status: "revoked" } : {}),
      },
    })

    if (payment.installmentId) {
      const part = await db.installmentSchedule.findUnique({
        where: { id: payment.installmentId },
      })
      if (part && part.paymentId === payment.id) {
        await db.installmentSchedule.update({
          where: { id: part.id },
          data: {
            status: part.dueAt < new Date() ? "overdue" : "pending",
            paidAt: null,
            paymentId: null,
          },
        })
      }
    }

    if (
      enrollment.scholarshipApplicationId &&
      amountPaidKobo < enrollment.totalDueKobo
    ) {
      await db.scholarshipApplication.updateMany({
        where: { id: enrollment.scholarshipApplicationId, status: "paid" },
        data: { status: "awarded" },
      })
    }

    if (amountPaidKobo === 0) {
      accessRemoved = await downgradeIfNoPaidEnrollment(payment.userId)
    }
  }

  await notifyUser({
    userId: payment.userId,
    type: "payment",
    title: "Payment record updated",
    body: accessRemoved
      ? "An offline payment on your account was reversed, so paid access was removed. Contact the admin if this looks wrong."
      : "An offline payment on your account was reversed. Contact the admin if this looks wrong.",
    href: "/dashboard",
  })

  return { ok: true, accessRemoved }
}
