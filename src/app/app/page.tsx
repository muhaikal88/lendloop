"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { CATEGORIES, CATEGORY_LABELS, CONDITION_LABELS, LIMITS, type Category } from "@convex/lib/domain";
import {
  AvailabilityBadge,
  Badge,
  Button,
  Card,
  Empty,
  ErrorText,
  Field,
  Loading,
  PageTitle,
  TrustedBadge,
  cx,
  inputClass,
} from "@/components/ui";
import { formatRange, todayIso } from "@/lib/format";
import { useRun } from "@/lib/useRun";

function addDays(iso: string, days: number) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
}

function RequestForm({ toolId, onDone }: { toolId: Id<"tools">; onDone: () => void }) {
  const request = useMutation(api.loans.request);
  const today = todayIso();
  const [startDate, setStart] = useState(today);
  const [endDate, setEnd] = useState(addDays(today, 2));
  const [note, setNote] = useState("");
  const { run, pending, error } = useRun();

  return (
    <form
      className="mt-4 space-y-3 border-t border-line pt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await run(() => request({ toolId, startDate, endDate, note: note || undefined }))) onDone();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="From">
          <input
            type="date"
            required
            className={inputClass}
            value={startDate}
            min={today}
            max={addDays(today, LIMITS.maxAdvanceDays)}
            onChange={(e) => {
              setStart(e.target.value);
              if (endDate < e.target.value) setEnd(e.target.value);
            }}
          />
        </Field>
        <Field label="Until">
          <input
            type="date"
            required
            className={inputClass}
            value={endDate}
            min={startDate}
            max={addDays(startDate, LIMITS.maxLoanDays - 1)}
            onChange={(e) => setEnd(e.target.value)}
          />
        </Field>
      </div>
      <Field label="Note for the lender (optional)">
        <input
          className={inputClass}
          maxLength={LIMITS.noteMax}
          value={note}
          placeholder="What's it for?"
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Sending…" : "Send request"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export default function BrowsePage() {
  const [category, setCategory] = useState<Category | undefined>();
  const tools = useQuery(api.tools.list, { category });
  const [openId, setOpenId] = useState<Id<"tools"> | null>(null);

  return (
    <>
      <PageTitle title="Browse tools" hint="Everything your neighbors are lending. Request dates and the owner decides." />

      <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
        {[undefined, ...CATEGORIES].map((c) => (
          <button
            key={c ?? "all"}
            onClick={() => setCategory(c)}
            aria-pressed={category === c}
            className={cx(
              "rounded-full border px-3.5 py-1.5 text-sm transition-colors",
              category === c ? "border-ink bg-ink text-paper" : "border-line bg-card text-muted hover:text-ink",
            )}
          >
            {c ? CATEGORY_LABELS[c] : "All"}
          </button>
        ))}
      </div>

      {tools == null ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>{category ? `Nothing in ${CATEGORY_LABELS[category]} yet.` : "No tools listed yet."}</Empty>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool) => (
            <li key={tool._id}>
              <Card className="flex h-full flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{tool.name}</h3>
                    <p className="text-xs text-muted">
                      {CATEGORY_LABELS[tool.category]} · {CONDITION_LABELS[tool.condition]}
                    </p>
                  </div>
                  <AvailabilityBadge availability={tool.availability} />
                </div>
                {tool.description && <p className="mt-3 text-sm text-muted">{tool.description}</p>}
                {tool.bookedRanges.length > 0 && (
                  <p className="mt-3 text-xs text-muted">
                    Booked: {tool.bookedRanges.map((r) => formatRange(r.startDate, r.endDate)).join(", ")}
                  </p>
                )}
                <div className="mt-auto flex items-center justify-between gap-3 pt-5">
                  <div className="text-sm">
                    {tool.isMine ? (
                      <span className="text-muted">Your listing</span>
                    ) : (
                      <span className="flex flex-col">
                        <span>Lent by {tool.owner.name}</span>
                        {tool.owner.trusted && <TrustedBadge />}
                      </span>
                    )}
                  </div>
                  {!tool.isMine &&
                    (tool.hasPendingRequest ? (
                      <Badge tone="amber">Request sent</Badge>
                    ) : openId !== tool._id ? (
                      <Button size="sm" variant="secondary" onClick={() => setOpenId(tool._id)}>
                        Request
                      </Button>
                    ) : null)}
                </div>
                {openId === tool._id && <RequestForm toolId={tool._id} onDone={() => setOpenId(null)} />}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
