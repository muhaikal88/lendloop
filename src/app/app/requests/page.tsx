"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { LoanList, LoanRow } from "@/components/LoanRow";
import { Button, Empty, ErrorText, Loading, PageTitle } from "@/components/ui";
import { useRun } from "@/lib/useRun";

export default function MyRequestsPage() {
  const loans = useQuery(api.loans.myRequests);
  const cancel = useMutation(api.loans.cancel);
  const { run, pending, error } = useRun();

  return (
    <>
      <PageTitle title="My requests" hint="Things you asked to borrow." />
      <ErrorText>{error}</ErrorText>
      {loans == null ? (
        <Loading />
      ) : loans.length === 0 ? (
        <Empty>No requests yet. Find something on the Browse tab.</Empty>
      ) : (
        <LoanList>
          {loans.map((loan) => (
            <LoanRow
              key={loan._id}
              loan={loan}
              who={`Lender: ${loan.lender}`}
              actions={
                loan.status === "pending" ? (
                  <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => cancel({ loanId: loan._id }))}>
                    Withdraw
                  </Button>
                ) : loan.overdue ? (
                  <span className="text-sm text-rust">Please return it to {loan.lender}</span>
                ) : undefined
              }
            />
          ))}
        </LoanList>
      )}
    </>
  );
}
