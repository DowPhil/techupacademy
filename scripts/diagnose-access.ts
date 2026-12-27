/**
 * READ-ONLY diagnostic for "paid but shows Free" reports.
 *
 * - With emails: dumps user, enrollments, payments and scholarships
 *   (matched by userId AND by email) for each.
 * - With --scan: lists every student whose accessTier is "free" but who has
 *   an active, fully paid cohort enrollment.
 *
 * Usage:
 *   npx tsx scripts/diagnose-access.ts someone@example.com other@example.com
 *   npx tsx scripts/diagnose-access.ts --scan
 */
import { PrismaClient } from "@prisma/client"

const db = new PrismaClient()
const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString()}`
const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 16) : "-")

async function inspect(emailRaw: string) {
  const email = emailRaw.trim().toLowerCase()
  console.log(`\n================ ${email} ================`)

  const user = await db.user.findUnique({ where: { email } })
  const scholarshipsByEmail = await db.scholarshipApplication.findMany({
    where: { email },
  })

  if (!user) {
    console.log("No user with this email (they may have changed it).")
    const regs = await db.bootcampRegistration.findMany({ where: { email } })
    if (regs.length) console.log(`BootcampRegistration rows: ${regs.length}`)
  } else {
    console.log(
      `User ${user.id}  role=${user.role}  accessTier=${user.accessTier}  track=${user.track ?? "-"}  created=${day(user.createdAt)}  updated=${day(user.updatedAt)}`,
    )
  }

  const scholarshipsByUser = user
    ? await db.scholarshipApplication.findMany({ where: { userId: user.id } })
    : []
  const scholarships = new Map(
    [...scholarshipsByEmail, ...scholarshipsByUser].map((s) => [s.id, s]),
  )
  console.log(`\nScholarships (${scholarships.size}):`)
  for (const s of scholarships.values()) {
    console.log(
      `  ${s.id} cohort=${s.cohortId} status=${s.status} email=${s.email} userId=${s.userId ?? "-"} due=${naira(s.amountDueKobo)} deadline=${day(s.payDeadline)} revokedAt=${day(s.revokedAt)} created=${day(s.createdAt)}`,
    )
  }

  if (!user) return

  const enrollments = await db.cohortEnrollment.findMany({
    where: { userId: user.id },
    include: { installments: { orderBy: { index: "asc" } } },
  })
  console.log(`\nEnrollments (${enrollments.length}):`)
  for (const e of enrollments) {
    const fullyPaid = e.totalDueKobo > 0 && e.amountPaidKobo >= e.totalDueKobo
    console.log(
      `  ${e.id} cohort=${e.cohortId} type=${e.paymentType} status=${e.status} paid=${naira(e.amountPaidKobo)}/${naira(e.totalDueKobo)} fullyPaid=${fullyPaid} scholarshipId=${e.scholarshipApplicationId ?? "-"} updated=${day(e.updatedAt)}`,
    )
    for (const p of e.installments) {
      console.log(
        `     inst#${p.index} ${naira(p.amountKobo)} status=${p.status} due=${day(p.dueAt)} paidAt=${day(p.paidAt)}`,
      )
    }
  }

  const payments = await db.payment.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "asc" },
  })
  console.log(`\nPayments (${payments.length}):`)
  for (const p of payments) {
    console.log(
      `  ${p.paystackReference} kind=${p.kind} ${naira(p.amount)} status=${p.status} enrollment=${p.enrollmentId ?? "-"} created=${day(p.createdAt)}`,
    )
  }

  const notes = await db.notification.findMany({
    where: { userId: user.id, type: "payment" },
    orderBy: { createdAt: "asc" },
  })
  console.log(`\nPayment notifications (${notes.length}):`)
  for (const n of notes) {
    console.log(`  ${day(n.createdAt)}  ${n.title} — ${n.body}`)
  }
}

async function scan() {
  const enrollments = await db.cohortEnrollment.findMany({
    include: {
      user: { select: { email: true, accessTier: true } },
      installments: { select: { status: true } },
    },
  })
  const successByEnrollment = new Set(
    (
      await db.payment.findMany({
        where: { status: "success", enrollmentId: { not: null } },
        select: { enrollmentId: true },
      })
    ).map((p) => p.enrollmentId),
  )

  const fullyPaid = (e: { amountPaidKobo: number; totalDueKobo: number }) =>
    e.totalDueKobo > 0 && e.amountPaidKobo >= e.totalDueKobo
  const line = (e: (typeof enrollments)[number]) =>
    `  ${e.user.email}  tier=${e.user.accessTier}  enrollment=${e.id}  status=${e.status}  type=${e.paymentType}  paid=${naira(e.amountPaidKobo)}/${naira(e.totalDueKobo)}`

  const groups: Array<[string, typeof enrollments]> = [
    [
      'A. On "free" but has an active enrollment they paid towards',
      enrollments.filter(
        (e) =>
          e.status === "active" &&
          e.amountPaidKobo > 0 &&
          e.user.accessTier === "free",
      ),
    ],
    [
      "B. Enrollment revoked even though a payment on it succeeded",
      enrollments.filter(
        (e) => e.status === "revoked" && successByEnrollment.has(e.id),
      ),
    ],
    [
      "C. Fully paid but still has pending/overdue installments",
      enrollments.filter(
        (e) =>
          fullyPaid(e) &&
          e.installments.some(
            (i) => i.status === "pending" || i.status === "overdue",
          ),
      ),
    ],
  ]
  for (const [title, rows] of groups) {
    console.log(`\n${title}: ${rows.length}`)
    for (const e of rows) console.log(line(e))
  }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.includes("--scan")) await scan()
  for (const email of args.filter((a) => !a.startsWith("--"))) {
    await inspect(email)
  }
  if (!args.length) console.log("Pass emails and/or --scan.")
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
