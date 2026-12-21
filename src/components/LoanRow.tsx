import type { ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@convex/_generated/api";
import { formatRange } from "@/lib/format";
import { ActivityLine, StatusBadge } from "./ui";

export type LoanView = NonNullable<FunctionReturnType<typeof api.loans.myRequests>>[number];

export function LoanRow({ loan, who, actions }: { loan: LoanView; who: ReactNode; actions?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
      <div className="min-w-56 flex-1 space-y-1">
        <p className="font-medium">
          {loan.toolName}
          {!loan.toolActive && <span className="ml-2 text-xs font-normal text-muted">(listing removed)</span>}
        </p>
        <p className="text-sm text-muted">
          {who} · {formatRange(loan.startDate, loan.endDate)}
        </p>
        {loan.note && <p className="text-sm text-muted italic">&ldquo;{loan.note}&rdquo;</p>}
        <ActivityLine activity={loan.activity} />
      </div>
      <StatusBadge status={loan.status} overdue={loan.overdue} />
      {actions && <div className="flex gap-2">{actions}</div>}
    </li>
  );
}

export function LoanList({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mb-8">
      {title && <h2 className="mb-3 text-sm font-semibold tracking-wide text-muted uppercase">{title}</h2>}
      <ul className="divide-y divide-line rounded-2xl border border-line bg-card">{children}</ul>
    </section>
  );
}
