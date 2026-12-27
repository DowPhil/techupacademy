export type TrackOption = { id: string; label: string }

export type CohortRow = {
  id: string
  name: string
  description: string
  priceKobo: number
  status: string
  tracks: string[]
  scholarshipEnabled: boolean
  scholarshipPercentOff: number
  scholarshipConsentText: string | null
  scholarshipDeadlineDays: number
  installmentEnabled: boolean
  installmentCount: number
  installmentPercents: number[]
  installmentReminderDays: number[]
  installmentOverdueRemoveDays: number
  installmentIntervalDays: number
  createdAt: string
  enrollmentCount: number
  scholarshipCount: number
  couponCount: number
}

export type CouponRow = {
  id: string
  code: string
  percentOff: number
  cohortId: string | null
  cohortName: string | null
  maxUses: number | null
  usedCount: number
  expiresAt: string | null
  isActive: boolean
  createdAt: string
}

export type PaymentRow = {
  id: string
  studentName: string
  studentEmail: string
  cohortName: string | null
  kind: string
  /** paystack | bank_transfer | cash | other */
  method: string
  amountKobo: number
  status: string
  reference: string
  note: string | null
  recordedBy: string | null
  reversedBy: string | null
  reversedAt: string | null
  createdAt: string
}

export type PaymentStudentOption = {
  id: string
  name: string
  email: string
  track: string | null
  accessTier: string
  enrollments: Array<{
    cohortId: string
    track: string
    status: string
    paymentType: string
    totalDueKobo: number
    amountPaidKobo: number
  }>
  scholarships: Array<{
    cohortId: string
    track: string
    amountDueKobo: number
  }>
}
