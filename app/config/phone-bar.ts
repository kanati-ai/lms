import { helpPlace } from "./learner-menu";

/** One place on the phone's bottom bar, or in its More list. */
export type BarPlace<I extends string = string> = { label: string; icon: I | "help"; to: string };

/** The administration pages that come first on a phone, in this order (rule B48). */
const FIRST = ["Dashboard", "People", "Courses"] as const;

/**
 * The phone's bottom bar (rule B48). A learner's is their learner pages, then Help, as before. Someone who can open
 * administration pages has five places: Home, then the administration pages they can open in the order Dashboard,
 * People, Courses, then (where they open fewer than three) their next learner pages, then More, which lists
 * everything else they can open, ending with Help.
 */
export function phoneBarFor<I extends string>(
  learner: readonly { label: string; icon: I; to: string | null }[],
  admin: readonly { label: string; icon: I; pages: readonly { to: string | null }[] }[],
): { bar: BarPlace<I>[]; more: BarPlace<I>[] } {
  const own = learner.flatMap((i) => (i.to ? [{ label: i.label, icon: i.icon, to: i.to }] : []));
  const staff = admin.flatMap((g) => {
    const to = g.pages.find((p) => p.to)?.to;
    return to ? [{ label: g.label, icon: g.icon, to }] : [];
  });
  if (staff.length === 0) return { bar: [...own, { ...helpPlace }], more: [] };
  const home = own.find((p) => p.to === "/home");
  const first = FIRST.flatMap((label) => staff.filter((p) => p.label === label));
  const bar: BarPlace<I>[] = [...(home ? [home] : []), ...first];
  for (const p of own) if (bar.length < 4 && !bar.includes(p)) bar.push(p);
  const more: BarPlace<I>[] = [
    ...own.filter((p) => !bar.includes(p)),
    ...staff.filter((p) => !bar.includes(p)),
    { ...helpPlace },
  ];
  return { bar, more };
}
