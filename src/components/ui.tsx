import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { Availability, LoanStatus } from "@convex/lib/domain";
import { formatDate, timeAgo } from "@/lib/format";

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
};

export function Button({ variant = "primary", size = "md", className, ...props }: ButtonProps) {
  return (
    <button
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-full font-medium transition-colors",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-moss",
        "disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-8 px-3.5 text-sm" : "h-10 px-5 text-sm",
        variant === "primary" && "bg-ink text-paper hover:bg-moss",
        variant === "secondary" && "border border-line bg-card text-ink hover:border-ink/40",
        variant === "ghost" && "text-muted hover:text-ink",
        variant === "danger" && "border border-rust/30 text-rust hover:bg-rust-soft",
        className,
      )}
      {...props}
    />
  );
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "moss" | "amber" | "rust"; children: ReactNode }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        tone === "neutral" && "bg-line/60 text-muted",
        tone === "moss" && "bg-moss-soft text-moss",
        tone === "amber" && "bg-amber-soft text-amber",
        tone === "rust" && "bg-rust-soft text-rust",
      )}
    >
      {children}
    </span>
  );
}

export function AvailabilityBadge({ availability }: { availability: Availability }) {
  if (availability.state === "available") return <Badge tone="moss">Available</Badge>;
  if (availability.state === "reserved") return <Badge tone="amber">Booked from {formatDate(availability.from)}</Badge>;
  return availability.overdue ? (
    <Badge tone="rust">Overdue since {formatDate(availability.until)}</Badge>
  ) : (
    <Badge tone="amber">On loan until {formatDate(availability.until)}</Badge>
  );
}

const statusTone: Record<LoanStatus, "neutral" | "moss" | "amber" | "rust"> = {
  pending: "amber",
  approved: "moss",
  declined: "neutral",
  cancelled: "neutral",
  returned: "neutral",
};

export function StatusBadge({ status, overdue }: { status: LoanStatus; overdue?: boolean }) {
  if (overdue) return <Badge tone="rust">Overdue</Badge>;
  return <Badge tone={statusTone[status]}>{status[0].toUpperCase() + status.slice(1)}</Badge>;
}

export function TrustedBadge() {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-moss" title="Marked trusted by an admin">
      <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
        <path fill="currentColor" d="M8 1.5 2.5 3.6v4.1c0 3.2 2.3 5.9 5.5 6.8 3.2-.9 5.5-3.6 5.5-6.8V3.6L8 1.5Zm-.8 9.2L4.8 8.3l1-1 1.4 1.4 3.1-3.1 1 1-4.1 4.1Z" />
      </svg>
      Trusted lender
    </span>
  );
}

type Activity = {
  kind: "notification_sent" | "reminder_sent";
  channel: string;
  recipientRole?: "lender" | "borrower";
  occurredAt: number;
};

/** Latest automation events for a loan, e.g. "Reminder sent 2 days ago". */
export function ActivityLine({ activity }: { activity: Activity[] }) {
  if (activity.length === 0) return null;
  const latest = activity[0];
  const label =
    latest.kind === "reminder_sent"
      ? "Return reminder sent"
      : latest.recipientRole
        ? `${latest.recipientRole === "lender" ? "Lender" : "Borrower"} notified`
        : "Notification sent";
  return (
    <p className="text-xs text-muted">
      <span className="mr-1.5 inline-block size-1.5 rounded-full bg-moss align-middle" />
      {label} {timeAgo(latest.occurredAt)}
      {latest.channel === "mock" ? " (mock)" : ` via ${latest.channel}`}
    </p>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("rounded-2xl border border-line bg-card", className)}>{children}</div>;
}

export function PageTitle({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line px-6 py-12 text-center text-sm text-muted">
      {children}
    </div>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-sm text-rust">
      {children}
    </p>
  );
}

export function Loading() {
  return (
    <div className="space-y-3" aria-busy>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-20 animate-pulse rounded-2xl bg-line/40" />
      ))}
    </div>
  );
}

export const inputClass =
  "w-full rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none transition focus:border-moss focus:ring-2 focus:ring-moss/15";

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );
}
