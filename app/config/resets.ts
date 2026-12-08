/** The Progress resets list's kinds and periods (docs/features/admin-completion.md, section 5), for page and server. */
export const RESET_KINDS = { reset: "Progress reset", attempt: "Extra attempt" } as const;
export type ResetKind = keyof typeof RESET_KINDS;
export const RESET_PERIODS = [30, 90, 365, 0] as const;
