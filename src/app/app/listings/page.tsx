"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  CONDITIONS,
  CONDITION_LABELS,
  LIMITS,
  type Category,
  type Condition,
} from "@convex/lib/domain";
import { AvailabilityBadge, Badge, Button, Card, Empty, ErrorText, Field, Loading, PageTitle, inputClass } from "@/components/ui";
import { useRun } from "@/lib/useRun";

type Draft = { name: string; category: Category; condition: Condition; description: string };
const blank: Draft = { name: "", category: "power_tools", condition: "good", description: "" };

function ToolForm({
  initial,
  editingId,
  onDone,
}: {
  initial: Draft;
  editingId: Id<"tools"> | null;
  onDone: () => void;
}) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const [draft, setDraft] = useState(initial);
  const { run, pending, error } = useRun();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  return (
    <Card className="mb-8 p-5">
      <form
        className="grid gap-4 md:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await run(() => (editingId ? update({ toolId: editingId, ...draft }) : create(draft)));
          if (ok) {
            setDraft(blank);
            onDone();
          }
        }}
      >
        <h2 className="font-semibold md:col-span-2">{editingId ? "Edit listing" : "List a tool"}</h2>
        <Field label="Name">
          <input
            required
            className={inputClass}
            minLength={LIMITS.nameMin}
            maxLength={LIMITS.nameMax}
            value={draft.name}
            placeholder="Cordless drill"
            onChange={(e) => set("name", e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <select className={inputClass} value={draft.category} onChange={(e) => set("category", e.target.value as Category)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Condition">
            <select className={inputClass} value={draft.condition} onChange={(e) => set("condition", e.target.value as Condition)}>
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {CONDITION_LABELS[c]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="md:col-span-2">
          <Field label="Short description" hint={`${draft.description.length}/${LIMITS.descriptionMax}`}>
            <textarea
              rows={2}
              className={inputClass}
              maxLength={LIMITS.descriptionMax}
              value={draft.description}
              placeholder="What's included, anything to know before borrowing"
              onChange={(e) => set("description", e.target.value)}
            />
          </Field>
        </div>
        <div className="flex items-center gap-3 md:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : editingId ? "Save changes" : "Add listing"}
          </Button>
          {editingId && (
            <Button type="button" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
          )}
          <ErrorText>{error}</ErrorText>
        </div>
      </form>
    </Card>
  );
}

export default function ListingsPage() {
  const tools = useQuery(api.tools.mine);
  const remove = useMutation(api.tools.remove);
  const [editing, setEditing] = useState<{ id: Id<"tools">; draft: Draft } | null>(null);
  const { run, error } = useRun();

  return (
    <>
      <PageTitle title="My listings" hint="Tools you lend. Only you can edit or delete them." />
      <ToolForm
        key={editing?.id ?? "new"}
        initial={editing?.draft ?? blank}
        editingId={editing?.id ?? null}
        onDone={() => setEditing(null)}
      />
      <ErrorText>{error}</ErrorText>
      {tools == null ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>You haven&apos;t listed anything yet.</Empty>
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-card">
          {tools.map((tool) => (
            <li key={tool._id} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <div className="min-w-48 flex-1">
                <p className="font-medium">{tool.name}</p>
                <p className="text-xs text-muted">
                  {CATEGORY_LABELS[tool.category]} · {CONDITION_LABELS[tool.condition]}
                </p>
              </div>
              <AvailabilityBadge availability={tool.availability} />
              {tool.pendingRequests > 0 && (
                <Badge tone="amber">
                  {tool.pendingRequests} pending {tool.pendingRequests === 1 ? "request" : "requests"}
                </Badge>
              )}
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEditing({
                      id: tool._id,
                      draft: { name: tool.name, category: tool.category, condition: tool.condition, description: tool.description },
                    });
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    if (confirm(`Delete "${tool.name}"? Open requests will be cancelled.`)) {
                      run(() => remove({ toolId: tool._id }));
                    }
                  }}
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
