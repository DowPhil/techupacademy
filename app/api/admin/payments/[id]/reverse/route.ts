import { NextResponse } from "next/server"
import { isNextResponse, requireAdmin } from "@/lib/api-auth"
import { reverseManualPayment } from "@/lib/manual-payments"

type RouteContext = { params: Promise<{ id: string }> }

export async function POST(_request: Request, context: RouteContext) {
  const auth = await requireAdmin()
  if (isNextResponse(auth)) return auth

  const { id } = await context.params
  const result = await reverseManualPayment({
    adminId: auth.userId,
    paymentId: id,
  })
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status })
  }
  return NextResponse.json(result)
}
