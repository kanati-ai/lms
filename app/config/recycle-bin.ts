/**
 * The recycle bin's time (decision 0067): what is deleted waits there this many days, then is deleted for good. Kept
 * apart from the server code so the pages can say it too.
 */
export const BIN_DAYS = 30;
const DAY = 86_400_000;

/** The day something put in the bin at `binnedAt` will be deleted for good. */
export const goneOn = (binnedAt: Date) => new Date(binnedAt.getTime() + BIN_DAYS * DAY);

/** Days until something binned at `binnedAt` is deleted for good, part days counted whole: 0 once it is due. */
export const daysLeft = (binnedAt: Date, now = new Date()) =>
  Math.max(0, Math.ceil((goneOn(binnedAt).getTime() - now.getTime()) / DAY));
