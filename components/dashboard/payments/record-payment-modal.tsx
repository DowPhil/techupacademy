"use client"

import { useEffect, useId, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import toast from "react-hot-toast"

import { SolarIcon } from "@/components/icons/solar-icon"
import type {
  CohortRow,
  PaymentStudentOption,
  TrackOption,
} from "@/components/dashboard/payments/types"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  formatNgnFromKobo,
  koboToNaira,
  nairaToKobo,
} from "@/lib/cohort-pricing"
import { cn } from "@/lib/utils"

const inputClass =
  "h-10 rounded-lg border border-black/10 bg-transparent px-3 text-sm text-[#001752] shadow-none transition-[border-color,box-shadow] duration-150 ease-out placeholder:text-muted-foreground/70 focus-visible:border-[#00206F]/40 focus-visible:ring-2 focus-visible:ring-[#00206F]/12"

const primaryBtnClass =
  "h-10 rounded-lg bg-[#00206F] text-sm font-medium text-white transition-transform duration-150 ease-out hover:bg-[#001752] active:scale-[0.98]"

const ghostBtnClass =
  "h-10 rounded-lg border border-black/10 bg-transparent text-sm font-medium text-[#001752] transition-transform duration-150 ease-out hover:bg-black/[0.03] active:scale-[0.98]"

const METHODS = [
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
  { value: "other", label: "Other" },
]

function toNaira(kobo: number) {
  return kobo > 0 ? String(koboToNaira(kobo)) : ""
}

function parseKobo(naira: string) {
  const value = Number(naira)
  return Number.isFinite(value) && value > 0 ? nairaToKobo(value) : 0
}

export function RecordPaymentModal({
  open,
  onClose,
  cohorts,
  tracks,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  cohorts: CohortRow[]
  tracks: TrackOption[]
  onSaved: () => void
}) {
  const titleId = useId()
  const [mounted, setMounted] = useState(false)
  const [visible, setVisible] = useState(false)
  const [saving, setSaving] = useState(false)

  const [query, setQuery] = useState("")
  const [results, setResults] = useState<PaymentStudentOption[]>([])
  const [searching, setSearching] = useState(false)
  const [student, setStudent] = useState<PaymentStudentOption | null>(null)
  const [cohortId, setCohortId] = useState("")
  const [track, setTrack] = useState("")
  const [totalNaira, setTotalNaira] = useState("")
  const [amountNaira, setAmountNaira] = useState("")
  const [method, setMethod] = useState("bank_transfer")
  const [note, setNote] = useState("")

  const trackLabel = useMemo(
    () => new Map(tracks.map((t) => [t.id, t.label])),
    [tracks],
  )
  const cohort = cohorts.find((c) => c.id === cohortId) ?? null
  const enrollment =
    student?.enrollments.find((e) => e.cohortId === cohortId) ?? null
  const alreadyPaidKobo = enrollment?.amountPaidKobo ?? 0

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!open) {
      setVisible(false)
      return
    }
    setQuery("")
    setResults([])
    setStudent(null)
    setCohortId(
      cohorts.find((c) => c.status === "active")?.id ?? cohorts[0]?.id ?? "",
    )
    setTrack("")
    setTotalNaira("")
    setAmountNaira("")
    setMethod("bank_transfer")
    setNote("")
    const frame = requestAnimationFrame(() => setVisible(true))
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      cancelAnimationFrame(frame)
      document.body.style.overflow = prev
    }
  }, [open, cohorts])

  // Debounced student search.
  useEffect(() => {
    if (!open || student) return
    const q = query.trim()
    if (q.length < 2) return
    const timer = window.setTimeout(async () => {
      setSearching(true)
      try {
        const response = await fetch(
          `/api/admin/payments/students?q=${encodeURIComponent(q)}`,
        )
        const payload = (await response.json()) as {
          students?: PaymentStudentOption[]
        }
        setResults(payload.students || [])
      } catch {
        setResults([])
      } finally {
        setSearching(false)
      }
    }, 300)
    return () => window.clearTimeout(timer)
  }, [query, open, student])

  // Prefill track, total and amount from the student's record for a cohort.
  function applyDefaults(
    nextStudent: PaymentStudentOption | null,
    nextCohortId: string,
  ) {
    const nextCohort = cohorts.find((c) => c.id === nextCohortId)
    if (!nextStudent || !nextCohort) return
    const existing = nextStudent.enrollments.find(
      (e) => e.cohortId === nextCohort.id,
    )
    const scholarship = nextStudent.scholarships.find(
      (s) => s.cohortId === nextCohort.id,
    )
    const totalKobo =
      existing?.totalDueKobo ||
      scholarship?.amountDueKobo ||
      nextCohort.priceKobo
    const preferredTrack =
      existing?.track || scholarship?.track || nextStudent.track || ""
    setTrack(
      nextCohort.tracks.includes(preferredTrack)
        ? preferredTrack
        : nextCohort.tracks[0] ?? "",
    )
    setTotalNaira(toNaira(totalKobo))
    setAmountNaira(
      toNaira(Math.max(0, totalKobo - (existing?.amountPaidKobo ?? 0))),
    )
  }

  const totalKobo = parseKobo(totalNaira)
  const amountKobo = parseKobo(amountNaira)
  const balanceBefore = Math.max(0, totalKobo - alreadyPaidKobo)
  const balanceAfter = Math.max(0, balanceBefore - amountKobo)
  const overBalance = amountKobo > balanceBefore && totalKobo > 0

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!student) {
      toast.error("Pick a student.")
      return
    }
    if (!cohortId || !track) {
      toast.error("Pick a cohort and track.")
      return
    }
    if (totalKobo <= 0) {
      toast.error("Enter the total the student owes.")
      return
    }
    if (amountKobo <= 0) {
      toast.error("Enter the amount received.")
      return
    }
    if (overBalance) {
      toast.error("Amount is more than the outstanding balance.")
      return
    }
    setSaving(true)
    try {
      const response = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: student.id,
          cohortId,
          track,
          amountNaira: Number(amountNaira),
          totalDueNaira: Number(totalNaira),
          method,
          note: note.trim() || null,
        }),
      })
      const payload = (await response.json()) as {
        error?: string
        balanceAfterKobo?: number
      }
      if (!response.ok) {
        toast.error(payload.error || "Could not record payment.")
        return
      }
      toast.success(
        payload.balanceAfterKobo
          ? `Payment recorded. Balance ${formatNgnFromKobo(payload.balanceAfterKobo)}.`
          : "Payment recorded. Student is fully paid.",
      )
      onSaved()
      onClose()
    } catch {
      toast.error("Network error.")
    } finally {
      setSaving(false)
    }
  }

  if (!mounted || !open) return null

  const cohortItems = cohorts.map((c) => ({
    value: c.id,
    label: c.status === "active" ? c.name : `${c.name} (${c.status})`,
  }))
  const trackItems = (cohort?.tracks ?? []).map((id) => ({
    value: id,
    label: trackLabel.get(id) || id,
  }))

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Close overlay"
        className={cn(
          "absolute inset-0 bg-[#001028]/50 backdrop-blur-[4px] transition-opacity duration-200 ease-out",
          visible ? "opacity-100" : "opacity-0",
        )}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          "relative z-10 flex max-h-[min(94dvh,720px)] w-full max-w-[460px] flex-col overflow-hidden rounded-t-2xl border border-black/10 bg-[#fafafa] shadow-[0_28px_80px_-28px_rgba(0,16,40,0.55)] transition-[opacity,transform] duration-200 ease-out sm:rounded-2xl",
          visible
            ? "translate-y-0 scale-100 opacity-100"
            : "translate-y-3 scale-[0.985] opacity-0",
        )}
      >
        <div className="flex items-center justify-between border-b border-black/6 px-5 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-full bg-[#00206F]/8 text-[#00206F]">
              <SolarIcon name="card" className="size-4" />
            </span>
            <div>
              <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                Student payments
              </p>
              <h2
                id={titleId}
                className="text-sm font-semibold tracking-tight text-[#001752]"
              >
                Record offline payment
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-black/4 hover:text-[#001752] active:scale-[0.96]"
          >
            <SolarIcon name="close-circle" className="size-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => void submit(e)}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="pay-student">Student</FieldLabel>
                {student ? (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-black/10 bg-white px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#001752]">
                        {student.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {student.email}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge
                        variant="secondary"
                        className={
                          student.accessTier === "paid"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-[#f4f6fa] text-muted-foreground"
                        }
                      >
                        {student.accessTier === "paid" ? "Paid" : "Free"}
                      </Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setStudent(null)
                          setQuery("")
                          setResults([])
                        }}
                      >
                        Change
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="relative">
                      <SolarIcon
                        name="magnifer"
                        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                      />
                      <Input
                        id="pay-student"
                        autoComplete="off"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search name or email"
                        className={cn(inputClass, "pl-9")}
                      />
                    </div>
                    {query.trim().length >= 2 && !student ? (
                      <div className="mt-2 overflow-hidden rounded-lg border border-black/10 bg-white">
                        {searching && results.length === 0 ? (
                          <p className="px-3 py-3 text-sm text-muted-foreground">
                            Searching…
                          </p>
                        ) : results.length === 0 ? (
                          <p className="px-3 py-3 text-sm text-muted-foreground">
                            No students match.
                          </p>
                        ) : (
                          results.map((option) => (
                            <button
                              key={option.id}
                              type="button"
                              onClick={() => {
                                setStudent(option)
                                applyDefaults(option, cohortId)
                              }}
                              className="flex w-full items-center justify-between gap-3 border-b border-black/5 px-3 py-2.5 text-left transition-colors duration-150 last:border-b-0 hover:bg-[#f4f6fa]"
                            >
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-medium text-[#001752]">
                                  {option.name}
                                </span>
                                <span className="block truncate text-xs text-muted-foreground">
                                  {option.email}
                                </span>
                              </span>
                              <span className="shrink-0 text-xs text-muted-foreground">
                                {option.accessTier === "paid" ? "Paid" : "Free"}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>
                )}
              </Field>

              <div className="grid gap-5 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Cohort</FieldLabel>
                  <Select
                    value={cohortId}
                    onValueChange={(value) => {
                      if (value == null) return
                      setCohortId(String(value))
                      applyDefaults(student, String(value))
                    }}
                    modal={false}
                    items={cohortItems}
                  >
                    <SelectTrigger className={inputClass}>
                      <SelectValue placeholder="Pick a cohort" />
                    </SelectTrigger>
                    <SelectContent align="start" alignItemWithTrigger={false}>
                      {cohortItems.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Track</FieldLabel>
                  <Select
                    value={track}
                    onValueChange={(value) => {
                      if (value == null) return
                      setTrack(String(value))
                    }}
                    modal={false}
                    items={trackItems}
                  >
                    <SelectTrigger className={inputClass}>
                      <SelectValue placeholder="Pick a track" />
                    </SelectTrigger>
                    <SelectContent align="start" alignItemWithTrigger={false}>
                      {trackItems.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="pay-total">Total due (₦)</FieldLabel>
                  <Input
                    id="pay-total"
                    type="number"
                    min={1}
                    value={totalNaira}
                    onChange={(e) => setTotalNaira(e.target.value)}
                    placeholder="30000"
                    className={inputClass}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="pay-amount">
                    Amount received (₦)
                  </FieldLabel>
                  <Input
                    id="pay-amount"
                    type="number"
                    min={1}
                    value={amountNaira}
                    onChange={(e) => setAmountNaira(e.target.value)}
                    placeholder="30000"
                    className={cn(
                      inputClass,
                      overBalance && "border-red-300 focus-visible:border-red-400",
                    )}
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel>Payment method</FieldLabel>
                <Select
                  value={method}
                  onValueChange={(value) => {
                    if (value == null) return
                    setMethod(String(value))
                  }}
                  modal={false}
                  items={METHODS}
                >
                  <SelectTrigger className={inputClass}>
                    <SelectValue placeholder="Bank transfer" />
                  </SelectTrigger>
                  <SelectContent align="start" alignItemWithTrigger={false}>
                    {METHODS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel htmlFor="pay-note">Note (optional)</FieldLabel>
                <Textarea
                  id="pay-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                  maxLength={500}
                  placeholder="Bank reference, who received it, etc."
                  className={cn(inputClass, "h-auto min-h-[68px] resize-none py-2.5")}
                />
              </Field>

              {student && totalKobo > 0 ? (
                <div className="rounded-xl border border-black/6 bg-[#f7f8fb] px-3.5 py-3">
                  <p className="text-[11px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                    After this payment
                  </p>
                  <div className="mt-1.5 flex items-baseline justify-between gap-3">
                    <span className="text-sm text-muted-foreground tabular-nums">
                      {formatNgnFromKobo(
                        Math.min(totalKobo, alreadyPaidKobo + amountKobo),
                      )}{" "}
                      of {formatNgnFromKobo(totalKobo)} paid
                    </span>
                    {overBalance ? (
                      <span className="text-xs font-medium text-red-600">
                        Over balance by{" "}
                        {formatNgnFromKobo(amountKobo - balanceBefore)}
                      </span>
                    ) : balanceAfter === 0 ? (
                      <span className="text-xs font-medium text-emerald-700">
                        Fully paid
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-[#FB7801]">
                        {formatNgnFromKobo(balanceAfter)} left
                      </span>
                    )}
                  </div>
                  {alreadyPaidKobo > 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Already paid {formatNgnFromKobo(alreadyPaidKobo)} for this
                      cohort.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </FieldGroup>
          </div>

          <div className="flex items-center gap-2 border-t border-black/6 bg-white/80 px-5 py-4 backdrop-blur-sm sm:px-6">
            <Button
              type="button"
              variant="ghost"
              className={cn(ghostBtnClass, "flex-1")}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || !student}
              className={cn(primaryBtnClass, "flex-[1.4]")}
            >
              {saving ? "Recording…" : "Record payment"}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}
