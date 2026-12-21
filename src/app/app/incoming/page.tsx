"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { LoanList, LoanRow, type LoanView } from "@/components/LoanRow";
import { Button, Empty, ErrorText, Loading, PageTitle } from "@/components/ui";
import { useRun } from "@/lib/useRun";

export default function IncomingPage() {
  const loans = useQuery(api.loans.incoming);
  const decide = useMutation(api.loans.decide);
  const markReturned = useMutation(api.loans.markReturned);
  const { run, pending, error } = useRun();

  if (loans == null) return <Loading />;

  const waiting = loans.filter((l) => l.status === "pending");
  const active = loans.filter((l) => l.status === "approved");
  const history = loans.filter((l) => l.status !== "pending" && l.status !== "approved");

  const row = (loan: LoanView) => (
    <LoanRow
      key={loan._id}
      loan={loan}
      who={`Borrower: ${loan.borrower}`}
      actions={
        loan.status === "pending" ? (
          <>
            <Button size="sm" disabled={pending} onClick={() => run(() => decide({ loanId: loan._id, decision: "approve" }))}>
              Approve
            </Button>
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => decide({ loanId: loan._id, decision: "decline" }))}>
              Decline
            </Button>
          </>
        ) : loan.status === "approved" && loan.started ? (
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => markReturned({ loanId: loan._id }))}>
            Mark returned
          </Button>
        ) : loan.status === "approved" ? (
          <span className="text-sm text-muted">Starts soon</span>
        ) : undefined
      }
    />
  );

  return (
    <>
      <PageTitle title="Incoming requests" hint="Requests to borrow your tools. You approve, decline and confirm returns." />
      <ErrorText>{error}</ErrorText>
      {loans.length === 0 && <Empty>Nobody has asked to borrow your tools yet.</Empty>}
      {waiting.length > 0 && <LoanList title="Waiting for you">{waiting.map(row)}</LoanList>}
      {active.length > 0 && <LoanList title="Lent out and upcoming">{active.map(row)}</LoanList>}
      {history.length > 0 && <LoanList title="History">{history.map(row)}</LoanList>}
    </>
  );
}
