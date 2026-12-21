import { PublicToolBoard } from "@/components/PublicToolBoard";
import { SiteHeader } from "@/components/SiteHeader";

export default function HomePage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-20">
        <section className="grid gap-10 pt-10 pb-14 md:grid-cols-[1.2fr_1fr] md:items-end md:pt-20">
          <div>
            <p className="mb-4 text-sm font-medium text-moss">A tool library for your street</p>
            <h1 className="max-w-xl text-4xl leading-[1.05] font-semibold tracking-tight md:text-6xl">
              Borrow what you need. Lend what you don&apos;t.
            </h1>
          </div>
          <p className="max-w-md text-base text-muted md:justify-self-end">
            List the ladder in your garage, borrow a drill for the weekend. Requests, approvals and
            return reminders are handled for you.
          </p>
        </section>
        <PublicToolBoard />
      </main>
      <footer className="border-t border-line py-6 text-center text-xs text-muted">LendLoop</footer>
    </>
  );
}
