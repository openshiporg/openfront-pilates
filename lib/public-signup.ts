/**
 * Clients open their own account on the storefront. This is on with no settings; a studio that
 * takes sign-ups only at the desk sets PUBLIC_MEMBER_SIGNUPS_ALLOWED=false.
 */
export function publicSignupsAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PUBLIC_MEMBER_SIGNUPS_ALLOWED?.trim().toLowerCase() !== "false";
}
