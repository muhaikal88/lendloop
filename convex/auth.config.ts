import type { AuthConfig } from "convex/server";

// Clerk issues a JWT from the "convex" template (aud = "convex").
// Convex verifies it against the issuer's JWKS on every request.
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
