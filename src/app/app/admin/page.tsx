"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import { CATEGORY_LABELS } from "@convex/lib/domain";
import { LoanList, LoanRow } from "@/components/LoanRow";
import { Badge, Button, Card, Empty, ErrorText, Loading, PageTitle, TrustedBadge, cx } from "@/components/ui";
import { timeAgo } from "@/lib/format";
import { useRun } from "@/lib/useRun";

const sections = ["Loans", "Listings", "Members", "Automation"] as const;
type Section = (typeof sections)[number];

function Automation() {
  const status = useQuery(api.automation.adminStatus);
  const retry = useMutation(api.automation.retryDelivery);
  const { run, pending, error } = useRun();
  if (!status) return <Loading />;
  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-3">
        {(["delivered", "pending", "failed"] as const).map((k) => (
          <Card key={k} className="p-5">
            <p className="text-sm text-muted capitalize">{k}</p>
            <p className={cx("mt-1 text-3xl font-semibold", k === "failed" && status.counts.failed > 0 && "text-rust")}>
              {status.counts[k]}
            </p>
          </Card>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
      <section>
        <h2 className="mb-3 text-sm font-semibold tracking-wide text-muted uppercase">Deliveries to n8n that gave up</h2>
        {status.failedDeliveries.length === 0 ? (
          <Empty>None. Every event reached n8n.</Empty>
        ) : (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-card">
            {status.failedDeliveries.map((o) => (
              <li key={o._id} className="flex flex-wrap items-center gap-4 px-5 py-4 text-sm">
                <div className="flex-1">
                  <p className="font-medium">
                    {o.type} · {o.toolName}
                  </p>
                  <p className="text-muted">
                    {o.attempts} attempts · {o.lastError}
                  </p>
                </div>
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => retry({ outboxId: o._id }))}>
                  Retry
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="mb-3 text-sm font-semibold tracking-wide text-muted uppercase">Failed n8n runs</h2>
        {status.workflowFailures.length === 0 ? (
          <Empty>No workflow failures reported.</Empty>
        ) : (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-card">
            {status.workflowFailures.map((f) => (
              <li key={f._id} className="px-5 py-4 text-sm">
                <p className="font-medium">
                  {f.workflow}
                  {f.node && <span className="font-normal text-muted"> at {f.node}</span>}
                </p>
                <p className="text-muted">
                  {f.message} · execution {f.executionId ?? "?"} · {timeAgo(f.occurredAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="mb-3 text-sm font-semibold tracking-wide text-muted uppercase">Recent events</h2>
        <ul className="divide-y divide-line rounded-2xl border border-line bg-card">
          {status.recent.map((o) => (
            <li key={o._id} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
              <span>
                {o.type} · {o.toolName}
              </span>
              <span className="flex items-center gap-3 text-muted">
                {timeAgo(o.createdAt)}
                <Badge tone={o.status === "delivered" ? "moss" : o.status === "failed" ? "rust" : "amber"}>{o.status}</Badge>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Loans() {
  const loans = useQuery(api.loans.adminAll);
  if (!loans) return <Loading />;
  if (loans.length === 0) return <Empty>No loans yet.</Empty>;
  return (
    <LoanList>
      {loans.map((loan) => (
        <LoanRow key={loan._id} loan={loan} who={`${loan.borrower} borrows from ${loan.lender}`} />
      ))}
    </LoanList>
  );
}

function Listings() {
  const tools = useQuery(api.tools.adminList);
  const remove = useMutation(api.tools.adminRemove);
  const { run, pending, error } = useRun();
  if (!tools) return <Loading />;
  if (tools.length === 0) return <Empty>No active listings.</Empty>;
  return (
    <>
      <ErrorText>{error}</ErrorText>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-card">
        {tools.map((tool) => (
          <li key={tool._id} className="flex flex-wrap items-center gap-4 px-5 py-4 text-sm">
            <div className="flex-1">
              <p className="font-medium">{tool.name}</p>
              <p className="text-muted">
                {CATEGORY_LABELS[tool.category]} · {tool.owner?.name ?? "Unknown"}
              </p>
            </div>
            <Button
              size="sm"
              variant="danger"
              disabled={pending}
              onClick={() => {
                if (confirm(`Remove "${tool.name}" from the board?`)) run(() => remove({ toolId: tool._id }));
              }}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Members() {
  const users = useQuery(api.users.adminList);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { run, pending, error } = useRun();
  if (!users) return <Loading />;
  return (
    <>
      <ErrorText>{error}</ErrorText>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-card">
        {users.map((u) => (
          <li key={u._id} className="flex flex-wrap items-center gap-4 px-5 py-4 text-sm">
            <div className="flex-1">
              <p className="font-medium">
                {u.name} {u.role === "admin" && <Badge>admin</Badge>}
              </p>
              <p className="text-muted">{u.email ?? "no email"}</p>
            </div>
            {u.trustedLender && <TrustedBadge />}
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => run(() => setTrusted({ userId: u._id, trusted: !u.trustedLender }))}
            >
              {u.trustedLender ? "Remove trusted" : "Mark trusted"}
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function AdminPage() {
  const me = useQuery(api.users.me);
  const [section, setSection] = useState<Section>("Loans");
  if (me === undefined) return <Loading />;
  if (me?.role !== "admin") return <Empty>This page is for admins.</Empty>;

  return (
    <>
      <PageTitle title="Admin" hint="Every loan, every listing, members and the automation health." />
      <div className="mb-6 flex flex-wrap gap-2">
        {sections.map((s) => (
          <button
            key={s}
            onClick={() => setSection(s)}
            aria-pressed={section === s}
            className={cx(
              "rounded-full border px-3.5 py-1.5 text-sm transition-colors",
              section === s ? "border-ink bg-ink text-paper" : "border-line bg-card text-muted hover:text-ink",
            )}
          >
            {s}
          </button>
        ))}
      </div>
      {section === "Loans" && <Loans />}
      {section === "Listings" && <Listings />}
      {section === "Members" && <Members />}
      {section === "Automation" && <Automation />}
    </>
  );
}
