import * as z from "zod";

/**
 * What a course needs before it is published (decision 0075): the site's rule, set by an administrator on Review and
 * sign-off. Shared by the settings page, the course builder's Review and Publish stages and the server's publish
 * check, so the rule a designer reads is the rule the server holds them to.
 */

export const REVIEW_RULES = ["none", "review", "signoff"] as const;
export type ReviewRule = (typeof REVIEW_RULES)[number];

export const courseReviewSchema = z.object({
  rule: z.enum(REVIEW_RULES, "Choose what a course needs before it is published."),
});
export type CourseReview = z.infer<typeof courseReviewSchema>;

/** As every site was before the rule existed: reviewers approve a course before it is published. */
export const defaultCourseReview = (): CourseReview => ({ rule: "review" });

export const courseReviewLabels = { rule: "Before a course is published" };

/** Each choice as the settings page offers it, and as the designer reads it on Review. */
export const RULE_CHOICES: Record<ReviewRule, { label: string; hint: string; says: string }> = {
  none: {
    label: "No review needed",
    hint: "A course can be published as soon as its checks are done. Designers can still send it for review.",
    says: "This organisation does not require a review: a course can be published once its checks are done.",
  },
  review: {
    label: "A review",
    hint: "Every reviewer in a round approves the version before it can be published.",
    says: "This organisation requires a review for every course: every reviewer approves the version before it is published.",
  },
  signoff: {
    label: "A review and a final sign-off",
    hint: "Every reviewer approves, then one named final approver signs the version off before Publish opens.",
    says: "This organisation requires a review and a final sign-off for every course: one named final approver signs off before Publish opens.",
  },
};

/** The rule in a few words, for Change history. */
export const ruleWords = (rule: unknown) =>
  typeof rule === "string" && rule in RULE_CHOICES ? RULE_CHOICES[rule as ReviewRule].label : String(rule);

/**
 * Whether a course may be published now under the rule, and if not why, in the designer's words. `state` is the
 * course's own; `signedOff` whether the latest round's final approver has signed it off; `approver` whether one is
 * named.
 */
export function publishGate(
  rule: ReviewRule,
  c: { isTemplate: boolean; state: string; signedOff: boolean; approver: boolean },
): { open: boolean; why: string } {
  if (c.isTemplate)
    return { open: false, why: "Templates cannot be published. Create a course from the template instead." };
  if (rule === "none")
    return c.state === "in_review"
      ? { open: false, why: "In review. Take it out of review, or wait for the reviewers, to publish it." }
      : { open: true, why: "" };
  if (c.state !== "approved")
    return {
      open: false,
      why:
        c.state === "in_review"
          ? "In review. It can be published once the reviewers approve it."
          : "Reviewers have not approved this version yet. Send it for review in Review.",
    };
  if (rule === "signoff" && !c.signedOff)
    return {
      open: false,
      why: c.approver
        ? "Waiting for the final approver to sign this version off."
        : "Name a final approver in Review: this organisation needs a final sign-off before publishing.",
    };
  return { open: true, why: "" };
}
