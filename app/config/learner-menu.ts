/**
 * The learner menu (docs/features/learner-menu.md). Built pages are links for everyone. A later item
 * has no page and is shown only to staff, greyed out, so learners never see features that do not
 * exist yet. The menu holds no later items at present: Live sessions, Discussions, Skills,
 * Achievements and Shop were taken out on 10 November 2026 and return when they are built.
 *
 * The pages keep the same names in the same order on every device (docs/features/learner-design.md, section 1):
 * Home, Learning, Record, Catalogue, then Help. The phone's bottom bar is made from this list.
 */
export type LearnerIcon =
  | "home"
  | "learning"
  | "catalogue"
  | "certificate"
  | "upcoming"
  | "resources"
  | "live"
  | "discussions"
  | "skills"
  | "achievements"
  | "shop";

export type LearnerItem = { label: string; icon: LearnerIcon } & (
  | { to: string; later?: never }
  | { to?: never; later: 2 | 3 }
);

export const learnerMenu: LearnerItem[] = [
  { label: "Home", icon: "home", to: "/home" },
  { label: "Learning", icon: "learning", to: "/learning" },
  { label: "Record", icon: "certificate", to: "/record" },
  { label: "Catalogue", icon: "catalogue", to: "/catalogue" },
];

/** Help closes the list of places: under Support in the side menu, the fifth place in the phone's bottom bar. */
export const helpPlace = { label: "Help", icon: "help", to: "/help" } as const;

/** The phone's bottom bar: the built learner pages in the menu's order, then Help. */
export function phoneBar<I extends string>(
  menu: readonly { label: string; icon: I; to: string | null }[],
): { label: string; icon: I | "help"; to: string }[] {
  return [
    ...menu.flatMap((i) => (i.to ? [{ label: i.label, icon: i.icon, to: i.to }] : [])),
    { ...helpPlace },
  ];
}

/** The learner pages' earlier addresses and where each now leads. */
export const OLD_ADDRESSES: Record<string, string> = {
  "/my-learning": "/learning",
  "/my-record": "/record",
  "/my-record/file": "/record/file",
};

/** Where an earlier address now leads, keeping whatever followed the question mark; null for any other address. */
export function movedTo(pathname: string, search = ""): string | null {
  const to = OLD_ADDRESSES[pathname.replace(/\/+$/, "") || "/"];
  return to ? `${to}${search}` : null;
}

/** Account menu entries after the account pages: help sits outside the account tabs. */
export const accountExtras = [{ to: "/help", label: "Help" }];

export type VisibleLearnerItem = { label: string; icon: LearnerIcon; to: string | null };

export function learnerMenuFor(staff: boolean): VisibleLearnerItem[] {
  return learnerMenu
    .filter((i) => staff || !i.later)
    .map((i) => ({ label: i.label, icon: i.icon, to: i.to ?? null }));
}
