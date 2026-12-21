import { auth } from "@clerk/nextjs/server";
import { MemberShell } from "@/components/MemberShell";

export default async function MemberLayout({ children }: LayoutProps<"/app">) {
  // Signed-out visitors are sent to sign-in before any member UI renders.
  await auth.protect();
  return <MemberShell>{children}</MemberShell>;
}
