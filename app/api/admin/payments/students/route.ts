import { NextResponse } from "next/server"
import { isNextResponse, requireAdmin } from "@/lib/api-auth"
import { db } from "@/lib/db"

/** Student lookup for the "Record offline payment" form. */
export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (isNextResponse(auth)) return auth

  const q = String(new URL(request.url).searchParams.get("q") ?? "").trim()
  if (q.length < 2) return NextResponse.json({ students: [] })

  const students = await db.user.findMany({
    where: {
      role: "student",
      OR: [
        { email: { contains: q, mode: "insensitive" } },
        { name: { contains: q, mode: "insensitive" } },
      ],
    },
    orderBy: { name: "asc" },
    take: 8,
    select: {
      id: true,
      name: true,
      email: true,
      track: true,
      accessTier: true,
      cohortEnrollments: {
        select: {
          cohortId: true,
          track: true,
          status: true,
          paymentType: true,
          totalDueKobo: true,
          amountPaidKobo: true,
        },
      },
    },
  })

  const scholarships = students.length
    ? await db.scholarshipApplication.findMany({
        where: {
          status: "awarded",
          OR: [
            { userId: { in: students.map((s) => s.id) } },
            { email: { in: students.map((s) => s.email) } },
          ],
        },
        select: {
          userId: true,
          email: true,
          cohortId: true,
          track: true,
          amountDueKobo: true,
        },
      })
    : []

  return NextResponse.json({
    students: students.map((s) => ({
      id: s.id,
      name: s.name,
      email: s.email,
      track: s.track,
      accessTier: s.accessTier,
      enrollments: s.cohortEnrollments,
      scholarships: scholarships
        .filter((sch) => sch.userId === s.id || sch.email === s.email)
        .map((sch) => ({
          cohortId: sch.cohortId,
          track: sch.track,
          amountDueKobo: sch.amountDueKobo,
        })),
    })),
  })
}
