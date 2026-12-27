import { NextResponse } from "next/server"
import { isNextResponse, requireAdmin } from "@/lib/api-auth"
import { db } from "@/lib/db"
import {
  MANUAL_PAYMENT_METHODS,
  isManualMethod,
  recordManualPayment,
} from "@/lib/manual-payments"

const STATUSES = ["pending", "success", "failed", "reversed"]

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (isNextResponse(auth)) return auth

  const { searchParams } = new URL(request.url)
  const page = Math.max(1, Number(searchParams.get("page")) || 1)
  const pageSize = Math.min(
    100,
    Math.max(1, Number(searchParams.get("pageSize")) || 20),
  )
  const status = String(searchParams.get("status") ?? "").trim()
  const method = String(searchParams.get("method") ?? "").trim()
  const q = String(searchParams.get("q") ?? "").trim()

  const where: Record<string, unknown> = {}
  if (STATUSES.includes(status)) where.status = status
  if (method === "offline") {
    where.method = { in: [...MANUAL_PAYMENT_METHODS] }
  } else if (method === "paystack") {
    where.OR = [{ method: null }, { method: { isSet: false } }, { method: "paystack" }]
  }
  if (q) {
    where.user = {
      is: {
        OR: [
          { email: { contains: q, mode: "insensitive" } },
          { name: { contains: q, mode: "insensitive" } },
        ],
      },
    }
  }

  const [total, payments] = await Promise.all([
    db.payment.count({ where }),
    db.payment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { user: { select: { id: true, name: true, email: true } } },
    }),
  ])

  const cohortIds = [
    ...new Set(payments.map((p) => p.cohortId).filter(Boolean)),
  ] as string[]
  const adminIds = [
    ...new Set(
      payments
        .flatMap((p) => [p.recordedById, p.reversedById])
        .filter(Boolean),
    ),
  ] as string[]
  const [cohorts, admins] = await Promise.all([
    cohortIds.length
      ? db.cohort.findMany({
          where: { id: { in: cohortIds } },
          select: { id: true, name: true },
        })
      : [],
    adminIds.length
      ? db.user.findMany({
          where: { id: { in: adminIds } },
          select: { id: true, name: true },
        })
      : [],
  ])
  const cohortName = new Map(cohorts.map((c) => [c.id, c.name]))
  const adminName = new Map(admins.map((a) => [a.id, a.name]))

  return NextResponse.json({
    page,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    total,
    rows: payments.map((p) => ({
      id: p.id,
      studentName: p.user.name,
      studentEmail: p.user.email,
      cohortName: p.cohortId ? cohortName.get(p.cohortId) ?? null : null,
      kind: p.kind,
      method: isManualMethod(p.method) ? p.method : "paystack",
      amountKobo: p.amount,
      status: p.status,
      reference: p.paystackReference,
      note: p.note ?? null,
      recordedBy: p.recordedById ? adminName.get(p.recordedById) ?? null : null,
      reversedBy: p.reversedById ? adminName.get(p.reversedById) ?? null : null,
      reversedAt: p.reversedAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
    })),
  })
}

export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (isNextResponse(auth)) return auth

  const body = (await request.json().catch(() => ({}))) as {
    userId?: string
    cohortId?: string
    track?: string
    amountNaira?: number | string
    totalDueNaira?: number | string | null
    method?: string
    note?: string | null
  }

  const userId = String(body.userId ?? "").trim()
  const cohortId = String(body.cohortId ?? "").trim()
  const track = String(body.track ?? "").trim()
  if (!userId) {
    return NextResponse.json({ error: "Pick a student." }, { status: 400 })
  }
  if (!cohortId || !track) {
    return NextResponse.json(
      { error: "Pick a cohort and track." },
      { status: 400 },
    )
  }
  if (!isManualMethod(body.method)) {
    return NextResponse.json(
      { error: "Pick how the student paid." },
      { status: 400 },
    )
  }

  const amountNaira = Number(body.amountNaira)
  const totalNaira =
    body.totalDueNaira === null ||
    body.totalDueNaira === undefined ||
    body.totalDueNaira === ""
      ? null
      : Number(body.totalDueNaira)
  if (!Number.isFinite(amountNaira) || amountNaira <= 0) {
    return NextResponse.json(
      { error: "Enter the amount received." },
      { status: 400 },
    )
  }
  if (totalNaira !== null && (!Number.isFinite(totalNaira) || totalNaira <= 0)) {
    return NextResponse.json(
      { error: "Enter a valid total due." },
      { status: 400 },
    )
  }

  const note = typeof body.note === "string" ? body.note.slice(0, 500) : null

  const result = await recordManualPayment({
    adminId: auth.userId,
    userId,
    cohortId,
    track,
    amountKobo: Math.round(amountNaira * 100),
    totalDueKobo: totalNaira === null ? null : Math.round(totalNaira * 100),
    method: body.method,
    note,
  })
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status })
  }
  return NextResponse.json(result)
}
