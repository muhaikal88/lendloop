import Link from "next/link";

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="9" className="fill-ink" />
        <path
          d="M11 12.5a4.5 4.5 0 1 0 0 7h10a4.5 4.5 0 1 0 0-7H11Z"
          fill="none"
          stroke="#f7f5f0"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>
      LendLoop
    </Link>
  );
}
