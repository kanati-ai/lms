import type { RoleTour, TourWho } from "~/config/role-tours";

/**
 * Who is offered which screen tour, and when (decision 0102). A tour is offered unprompted at most once to each
 * person, the first time they open its screen; Help on the screen starts it at any time.
 */

/** What a tour needs to know about the person looking at its screen. */
export type TourPerson = {
  permissions: readonly string[];
  /** They manage at least one group. */
  groupManager: boolean;
  /** They review the course on screen (set by the review screen only). */
  reviewer?: boolean;
};

/**
 * Rule B51: a tour is offered, and started from Help, only to a person who can use its screen: Settings to people who
 * look after settings, Reports to people who can see reports, a group's tour to its managers, the designers' tours to
 * people who build courses, and Reviewing a course to a reviewer of that course.
 */
export function mayTakeTour(tour: Pick<RoleTour, "who">, person: TourPerson): boolean {
  const who: TourWho = tour.who ?? { everyone: true };
  if ("everyone" in who) return true;
  if ("staff" in who) return person.permissions.length > 0;
  if ("anyOf" in who) return who.anyOf.some((p) => person.permissions.includes(p));
  if ("groupManager" in who) return person.groupManager;
  return person.reviewer === true;
}

/** What the site and the person's record say, for whether a tour is offered unprompted. */
export type TourOfferState = {
  /** The tours this person has finished, skipped or said no to (rule B52), on any device. */
  seen: readonly string[];
  /** The site's first-visit tour setting (rule K21). */
  tourOn: boolean;
  /** This is the visitor demo, whose own visitor tours run on its screens (rule K22). */
  visitorDemo: boolean;
};

/**
 * Whether the tour is offered unprompted as the person opens its screen. Rule B52: at most once, never again once
 * finished, skipped or declined. Rule K21: never while the site's first-visit tour setting is off. Rule K22: never on
 * the visitor demo, where the visitor tours are on its screens. Rule B51 also holds.
 */
export function offerTour(tour: RoleTour, person: TourPerson, state: TourOfferState): boolean {
  if (!mayTakeTour(tour, person)) return false;
  if (!state.tourOn || state.visitorDemo) return false;
  return !state.seen.includes(tour.id);
}

/** The record after a tour is finished, skipped or declined: its id added once (rule B52). */
export function withTourSeen(seen: readonly string[], tourId: string): string[] {
  return seen.includes(tourId) ? [...seen] : [...seen, tourId];
}
