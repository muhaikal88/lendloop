import { clerkMiddleware } from "@clerk/nextjs/server";

// Clerk session handling for every request. Access checks live where the data
// is: the /app layout requires a session and every Convex function checks the
// caller's identity and role again.
export default clerkMiddleware();

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
