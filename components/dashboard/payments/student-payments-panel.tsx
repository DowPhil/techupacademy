"use client"

import { useCallback, useEffect, useState } from "react"
import toast from "react-hot-toast"

import { SolarIcon } from "@/components/icons/solar-icon"
import { RecordPaymentModal } from "@/components/dashboard/payments/record-payment-modal"
import type {
  CohortRow,
  PaymentRow,
  TrackOption,
} from "@/components/dashboard/payments/types"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatNgnFromKobo } from "@/lib/cohort-pricing"

const PAGE_SIZE = 20

const METHOD_LABELS: Record<string, string> = {
  paystack: "Paystack",
  bank_transfer: "Bank transfer",
  cash: "Cash",
  other: "Other",
}

const STATUS_LABELS: Record<string, string> = {
  success: "Successful",
  pending: "Pending",
  failed: "Failed",
  reversed: "Reversed",
}

const STATUS_FILTERS = [
  { value: "all", label: "All statuses" },
  { value: "success", label: "Successful" },
  { value: "pending", label: "Pending" },
  { value: "failed", label: "Failed" },
  { value: "reversed", label: "Reversed" },
]

const METHOD_FILTERS = [
  { value: "all", label: "All methods" },
  { value: "paystack", label: "Paystack" },
  { value: "offline", label: "Offline" },
]

const headClass =
  "h-12 px-4 text-[12px] font-semibold tracking-[0.08em] text-muted-foreground uppercase"

const filterTriggerClass =
  "h-11 w-full rounded-xl border-black/[0.06] bg-[#f4f6fa] px-3.5 text-[15px] shadow-none sm:w-44 data-[size=default]:h-11"

function statusTone(status: string) {
  if (status === "success") return "bg-emerald-50 text-emerald-700"
  if (status === "pending") return "bg-[#eef2f9] text-[#00206F]"
  if (status === "failed") return "bg-red-50 text-red-700"
  if (status === "reversed") return "bg-[#fff1e6] text-[#9a4d00]"
  return "bg-[#f4f6fa] text-muted-foreground"
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value))
}

export function StudentPaymentsPanel({
  cohorts,
  tracks,
  onChanged,
}: {
  cohorts: CohortRow[]
  tracks: TrackOption[]
  onChanged: () => void
}) {
  const [rows, setRows] = useState<PaymentRow[]>([])
  const [page, setPage] = useState(1)
  const [pageCount, setPageCount] = useState(1)
  const [total, setTotal] = useState(0)
  const [query, setQuery] = useState("")
  const [debouncedQuery, setDebouncedQuery] = useState("")
  const [status, setStatus] = useState("")
  const [method, setMethod] = useState("")
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [reversingId, setReversingId] = useState<string | null>(null)

  const rangeStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1
  const rangeEnd = Math.min(page * PAGE_SIZE, total)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [query])

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(PAGE_SIZE),
        })
        if (debouncedQuery) params.set("q", debouncedQuery)
        if (status) params.set("status", status)
        if (method) params.set("method", method)
        const response = await fetch(`/api/admin/payments?${params.toString()}`)
        const payload = (await response.json()) as {
          rows?: PaymentRow[]
          pageCount?: number
          total?: number
          error?: string
        }
        if (!response.ok) {
          if (!silent) toast.error(payload.error || "Could not load payments.")
          return
        }
        setRows(payload.rows || [])
        setPageCount(payload.pageCount || 1)
        setTotal(payload.total || 0)
      } catch {
        if (!silent) toast.error("Network error while loading payments.")
      } finally {
        setLoading(false)
      }
    },
    [debouncedQuery, method, page, status],
  )

  useEffect(() => {
    void load(false)
  }, [load])

  function refresh() {
    void load(true)
    onChanged()
  }

  async function reverse(row: PaymentRow) {
    if (
      !window.confirm(
        `Reverse the ${formatNgnFromKobo(row.amountKobo)} payment for ${row.studentName}? If nothing else is paid, they lose paid access.`,
      )
    ) {
      return
    }
    setReversingId(row.id)
    try {
      const response = await fetch(`/api/admin/payments/${row.id}/reverse`, {
        method: "POST",
      })
      const payload = (await response.json()) as {
        error?: string
        accessRemoved?: boolean
      }
      if (!response.ok) {
        toast.error(payload.error || "Could not reverse payment.")
        return
      }
      toast.success(
        payload.accessRemoved
          ? "Payment reversed. Student is back on free access."
          : "Payment reversed.",
      )
      refresh()
    } catch {
      toast.error("Network error.")
    } finally {
      setReversingId(null)
    }
  }

  return (
    <div className="flex flex-col gap-5 px-4 lg:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-[1.35rem] font-semibold tracking-tight text-[#001752]">
            Student payments
          </h2>
          <p className="mt-1 text-[14.5px] text-muted-foreground">
            Paystack and offline payments · {total} match
            {total > 0 ? ` · showing ${rangeStart}-${rangeEnd}` : ""}
          </p>
        </div>
        <Button
          onClick={() => setModalOpen(true)}
          className="h-11 gap-2 rounded-xl bg-[#00206F] px-4 text-white hover:bg-[#001752]"
        >
          <SolarIcon name="add-circle" className="size-4" />
          Record offline payment
        </Button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative sm:flex-1">
          <SolarIcon
            name="magnifer"
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search student name or email"
            className="h-11 rounded-xl border-black/[0.06] bg-[#f4f6fa] px-3.5 pl-10 text-[15px] shadow-none focus-visible:border-[#00206F]/30 focus-visible:bg-white focus-visible:ring-3 focus-visible:ring-[#00206F]/10 md:text-[15px]"
          />
        </div>
        <Select
          value={method || "all"}
          onValueChange={(value) => {
            if (value == null) return
            setMethod(value === "all" ? "" : String(value))
            setPage(1)
          }}
          modal={false}
          items={METHOD_FILTERS}
        >
          <SelectTrigger className={filterTriggerClass}>
            <SelectValue placeholder="All methods" />
          </SelectTrigger>
          <SelectContent align="end" alignItemWithTrigger={false}>
            {METHOD_FILTERS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={status || "all"}
          onValueChange={(value) => {
            if (value == null) return
            setStatus(value === "all" ? "" : String(value))
            setPage(1)
          }}
          modal={false}
          items={STATUS_FILTERS}
        >
          <SelectTrigger className={filterTriggerClass}>
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent align="end" alignItemWithTrigger={false}>
            {STATUS_FILTERS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="admin-panel overflow-hidden">
        <Table>
          <TableHeader className="bg-[#f4f6fa]/90">
            <TableRow className="hover:bg-transparent">
              <TableHead className={headClass}>Student</TableHead>
              <TableHead className={headClass}>Cohort</TableHead>
              <TableHead className={headClass}>Amount</TableHead>
              <TableHead className={headClass}>Method</TableHead>
              <TableHead className={headClass}>Date</TableHead>
              <TableHead className={headClass}>Status</TableHead>
              <TableHead className={`${headClass} text-right`}>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="px-4 py-10 text-center text-sm text-muted-foreground"
                >
                  Loading payments…
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="px-4 py-12 text-center">
                  <span className="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl bg-[#00206F]/8 text-[#00206F]">
                    <SolarIcon name="card" className="size-5" />
                  </span>
                  <p className="text-sm font-medium text-[#001752]">
                    No payments found
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Try another search or filter, or record an offline payment.
                  </p>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => {
                const offline = row.method !== "paystack"
                return (
                  <TableRow key={row.id}>
                    <TableCell className="px-4 py-3">
                      <p className="font-medium text-[#001752]">
                        {row.studentName}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {row.studentEmail}
                      </p>
                    </TableCell>
                    <TableCell className="px-4 py-3 text-sm">
                      {row.cohortName || (row.kind === "module" ? "Module" : "—")}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-sm font-medium tabular-nums">
                      {formatNgnFromKobo(row.amountKobo)}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-sm">
                      <p>{METHOD_LABELS[row.method] || row.method}</p>
                      {offline && (row.recordedBy || row.note) ? (
                        <p
                          className="mt-0.5 max-w-[220px] truncate text-xs text-muted-foreground"
                          title={row.note || undefined}
                        >
                          {row.recordedBy ? `by ${row.recordedBy}` : ""}
                          {row.recordedBy && row.note ? " · " : ""}
                          {row.note || ""}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-sm whitespace-nowrap">
                      {formatDate(row.createdAt)}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <Badge variant="secondary" className={statusTone(row.status)}>
                        {STATUS_LABELS[row.status] || row.status}
                      </Badge>
                      {row.status === "reversed" && row.reversedBy ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          by {row.reversedBy}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-right">
                      {offline && row.status === "success" ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={reversingId === row.id}
                          onClick={() => void reverse(row)}
                        >
                          {reversingId === row.id ? "Reversing…" : "Reverse"}
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Page {page} of {pageCount}
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            <SolarIcon name="alt-arrow-left" className="size-4" />
            Prev
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= pageCount}
            onClick={() => setPage(page + 1)}
          >
            Next
            <SolarIcon name="alt-arrow-right" className="size-4" />
          </Button>
        </div>
      </div>

      <RecordPaymentModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        cohorts={cohorts}
        tracks={tracks}
        onSaved={refresh}
      />
    </div>
  )
}
