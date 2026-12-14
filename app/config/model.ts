import * as z from "zod";
import {
  coursePricesLabels,
  coursePricesSchema,
  defaultCoursePrices,
  defaultPayments,
  paymentsLabels,
  paymentsSchema,
} from "../integrations/payments/config";
import { defaultSingleSignOn, singleSignOnLabels, singleSignOnSchema } from "../integrations/sso/config";
import { defaultWebhooks, webhooksLabels, webhooksSchema } from "../integrations/webhooks/config";
import { addonsSettingsSchema, defaultAddons, skinFileSchema } from "./addons";
import { aiSchema, defaultAi } from "./ai";
import { checkArrival } from "./ai-privacy";
import { catalogueSchema, defaultCatalogue } from "./catalogue";
import { contrastRatio } from "./contrast";
import { courseLooksLabels, courseLooksSchema, defaultCourseLooks } from "./course-schemes";
import { defaultHelp, helpSchema } from "./help";
import { defaultLabels, labelsSchema } from "./labels";
import { menuColourKeys } from "./menu-colours";
import { defaultNotifications, notificationsSchema } from "./notifications";
import { defaultPackageChecks, packageChecksSchema } from "./package-checks";
import {
  type CustomType,
  isPermission,
  type Permission,
  permissionLabels,
  roleKeys,
  roles,
} from "./permissions";
import { profileFieldsSchema } from "./profile-fields";
import { defaultRetention, retentionSchema } from "./retention";
import { courseReviewLabels, courseReviewSchema, defaultCourseReview } from "./review-rule";
import { defaultSecurityAlerts, securityAlertsLabels, securityAlertsSchema } from "./security-alerts";
import { BUILT_IN_SKINS, defaultSkin, MOST_CUSTOM_SKINS, skinProblem } from "./skins";
import { defaultStatistics, statisticsSchema } from "./statistics";

/**
 * The configuration model: every setting an administrator or the AI assistant can change.
 * Each section is validated as a whole; nothing reaches the database without passing these rules.
 */
const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit colour code, like #1f6f78.");

/** An email template: subject and body, with {placeholders} limited to the ones the email can fill in. */
function emailTemplate(allowed: string[]) {
  const check = (text: string) =>
    [...text.matchAll(/\{([^{}]*)\}/g)].every((m) => allowed.includes(String(m[1])));
  const message = `Use only these placeholders: ${allowed.map((a) => `{${a}}`).join(", ")}.`;
  return z.object({
    subject: z
      .string()
      .trim()
      .min(1, "Enter a subject.")
      .max(150, "Keep the subject under 150 characters.")
      .refine(check, message),
    body: z
      .string()
      .trim()
      .min(1, "Enter the email's text.")
      .max(5000, "Keep the text under 5,000 characters.")
      .refine(check, message),
  });
}

/** The most an organisation's own context for the AI briefings may run to: about a page. */
export const CLAUDE_CONTEXT_LIMIT = 2_000;

export { isStandardColour, STANDARD_COLOURS } from "./standard-colour";

const signatureKey = z.union([
  z.literal(""),
  z.string().regex(/^signatures\/[0-9a-f-]{36}\.(png|jpg)$/, "Upload the signature again."),
]);

/**
 * The longest times sign-in and sessions may be set to (ASVS 4.0.3 level 2, V2.7.2 and V3.3.2). Values saved before
 * these limits are brought within them when they are read (`upgradeStored`), so nothing else in the section is lost.
 */
export const MOST = { learnerDays: 30, staffHours: 12, staffIdleMinutes: 30, linkMinutes: 10 } as const;

/** The built-in user types with administration rights (group managers manage people too). */
const ALWAYS_CHECKED = new Set(
  Object.entries(roles)
    .filter(([key, r]) => key === "group-manager" || r.permissions.length > 0)
    .map(([key]) => key),
);

/** A section as it was saved, brought up to today's rules before it is checked (app/config/store.server.ts). */
export function upgradeStored(key: string, value: Record<string, unknown>): Record<string, unknown> {
  if (key !== "sessions") return value;
  const v = { ...value };
  // Staff once stayed signed in for a number of days: the hours replace it.
  delete v.staffDays;
  if (v.staffIdleMinutes === null) v.staffIdleMinutes = MOST.staffIdleMinutes;
  // Built-in user types with administration rights always have multi-factor authentication, so are not listed.
  if (Array.isArray(v.checkTypes)) v.checkTypes = v.checkTypes.filter((k) => !ALWAYS_CHECKED.has(String(k)));
  for (const k of Object.keys(MOST) as (keyof typeof MOST)[])
    if (typeof v[k] === "number") v[k] = Math.min(v[k] as number, MOST[k]);
  return v;
}

export const settingsSchema = {
  site: z.object({
    name: z.string().trim().min(1, "Enter a site name.").max(80, "Keep the site name under 80 characters."),
    supportEmail: z.union([z.email("Enter a valid email address, or leave it blank."), z.literal("")]),
    /** Read the public release list once a day and say on the dashboard when a newer version exists (decision 27). */
    updateCheck: z.boolean("Choose whether the site checks for new versions.").default(true),
  }),
  branding: z
    .object({
      primaryColour: colour,
      primaryTextColour: colour,
      // A storage key created by the LMS when a logo is uploaded, or blank for no logo.
      logoKey: z.union([
        z.literal(""),
        z.string().regex(/^logos\/[0-9a-f-]{36}\.(png|jpg|webp)$/, "Upload the logo again."),
      ]),
      logoAlt: z.string().trim().max(150, "Keep the logo description under 150 characters."),
      /**
       * The earlier menu panel's colour. The frame is neutral on every site (decision 50), so this is no longer shown or
       * read; it stays so that stored settings load and save as they are.
       */
      menuColour: z.enum(menuColourKeys, "Choose a menu colour.").default("blue"),
      /**
       * Whether the earlier frame was tinted with the main colour. The frame is neutral on every site (decision 50),
       * so this is no longer shown or read; it stays so that stored settings load and save as they are.
       */
      tintFrame: z.boolean("Choose whether the menu and top bar are tinted.").default(true),
      /** The sign-in page's background picture, or blank for the colour wash. */
      pictureKey: z
        .union([
          z.literal(""),
          z.string().regex(/^backgrounds\/[0-9a-f-]{36}\.(png|jpg|webp)$/, "Upload the picture again."),
        ])
        .default(""),
      /** The picture's focal point, the part kept in view on every screen: per cent across and down. */
      pictureX: z.number("Choose a focal point.").int().min(0).max(100).default(50),
      pictureY: z.number("Choose a focal point.").int().min(0).max(100).default(50),
      /** The browser tab icon: a square PNG, or blank for the Kanati mark (or the logo, below). */
      faviconKey: z
        .union([z.literal(""), z.string().regex(/^icons\/[0-9a-f-]{36}\.png$/, "Upload the icon again.")])
        .default(""),
      /** With no icon of its own, use the logo as the browser tab icon. */
      faviconFromLogo: z.boolean("Choose whether the logo is the browser tab icon.").default(false),
    })
    .refine((b) => contrastRatio(b.primaryColour, b.primaryTextColour) >= 4.5, {
      message:
        "The text colour must contrast with the main colour by at least 4.5 to 1, so everyone can read buttons.",
      path: ["primaryTextColour"],
    })
    .refine((b) => b.logoKey === "" || b.logoAlt !== "", {
      message: "Describe the logo for people using screen readers, for example the organisation's name.",
      path: ["logoAlt"],
    }),
  /** How the site's emails look and who they come from (docs/features/branding.md). */
  emailLook: z.object({
    branded: z.boolean("Choose whether emails carry the logo and colour.").default(true),
    senderName: z.string().trim().max(80, "Keep the sender name under 80 characters.").default(""),
    senderAddress: z
      .union([z.email("Enter a valid email address, or leave it blank."), z.literal("")])
      .default(""),
  }),
  /** Who signs certificates (docs/features/branding.md): left blank, certificates carry no signature. */
  certificateLook: z
    .object({
      signerName: z.string().trim().max(80, "Keep the name under 80 characters.").default(""),
      signerRole: z.string().trim().max(80, "Keep the role under 80 characters.").default(""),
      signatureKey: signatureKey.default(""),
    })
    .refine((c) => c.signatureKey === "" || c.signerName !== "", {
      message: "Add the name of the person who signs, or remove the signature.",
      path: ["signerName"],
    }),
  welcome: z.object({
    heading: z.string().trim().min(1, "Enter a heading.").max(120, "Keep the heading under 120 characters."),
    body: z.string().trim().max(2000, "Keep the welcome text under 2,000 characters."),
  }),
  welcomeEmail: emailTemplate(["name", "firstName", "site", "signInLink"]),
  leadWelcomeEmail: emailTemplate(["name", "firstName", "site", "group", "signInLink"]),
  groupRules: z.object({
    membership: z.enum(["multiple", "single"], "Choose whether people can be in several groups or one."),
  }),
  groupManagers: z.object({
    leadsManage: z.boolean(),
  }),
  profileFields: profileFieldsSchema,
  notifications: notificationsSchema,
  /**
   * Claude's connection to the site (docs/features/admin-assistant.md): off until an administrator switches it on.
   * The organisation's own context joins every role's briefing on the site (decision 0071). It goes to everyone's
   * AI, so it holds no personal details; only an administrator changes it, never an AI.
   */
  claude: z.object({
    on: z.boolean(),
    context: z
      .string()
      .trim()
      .max(
        CLAUDE_CONTEXT_LIMIT,
        `Keep the context under ${CLAUDE_CONTEXT_LIMIT.toLocaleString("en-GB")} characters.`,
      )
      .refine((text) => {
        const r = checkArrival(text);
        return r.ok || r.problem !== "personal";
      }, "Take out personal details such as email addresses and phone numbers: the context goes to everyone's AI.")
      .default(""),
  }),
  /**
   * A demonstration site (docs/features/demo-site.md): only here can people be Demo administrators, and on
   * Cloudflare every night its courses, groups and learners are replaced with the example set. Off unless an
   * administrator switches it on.
   */
  demo: z.object({ on: z.boolean() }),
  /**
   * The learning record store (decision 0016): the other websites whose pages may send it records from a visitor's
   * browser, as well as the site itself and its content address. None unless an administrator lists one.
   */
  recordStore: z.object({
    websites: z
      .array(
        z
          .string()
          .trim()
          .max(200, "At most 200 characters.")
          .regex(
            /^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/i,
            "A website's address: https:// and its name, nothing after.",
          ),
      )
      .max(20, "At most 20 websites."),
  }),
  courseKit: packageChecksSchema,
  /** What a course needs before it is published: a review, and a final sign-off (decision 0075). */
  courseReview: courseReviewSchema,
  /**
   * How much file storage the site's hosting plan includes, in GB, for the course builder's storage bar (decision
   * 0085). The organisation's own figure, whatever the host; empty (null) until an administrator gives one.
   */
  fileStorage: z.object({
    includedGb: z
      .number("Enter the storage in GB as a number, such as 10, or leave it blank.")
      .positive("Enter more than 0 GB, or leave it blank.")
      .max(1_000_000, "At most 1,000,000 GB.")
      .nullable()
      .default(null),
  }),
  /** A ceiling on automatic emails, so a fault or a mistake cannot run up the email provider's bill. */
  emailLimit: z.object({
    perDay: z.number().int().min(50, "At least 50 a day.").max(100_000, "At most 100,000 a day."),
  }),
  sessions: z
    .object({
      // At most what ASVS 4.0.3 level 2 allows (V3.3.2, docs/features/sign-in-and-sessions.md): staff sign in again
      // after 12 hours or 30 minutes idle; learners after 30 days, a longer time accepted for people who see and
      // change only their own learning (the risk is recorded in docs/security/level2/a.md).
      learnerDays: z
        .number()
        .int()
        .min(1, "At least a day.")
        .max(MOST.learnerDays, `At most ${MOST.learnerDays} days.`),
      staffHours: z
        .number()
        .int()
        .min(1, "At least an hour.")
        .max(MOST.staffHours, `At most ${MOST.staffHours} hours.`),
      /** Minutes without activity before signing out; null for never. */
      learnerIdleMinutes: z
        .number()
        .int()
        .min(15, "At least 15 minutes.")
        .max(10_080, "At most 7 days.")
        .nullable(),
      staffIdleMinutes: z
        .number({ error: `Choose a time of ${MOST.staffIdleMinutes} minutes or less.` })
        .int()
        .min(5, "At least 5 minutes.")
        .max(MOST.staffIdleMinutes, `At most ${MOST.staffIdleMinutes} minutes.`),
      // A sign-in link is an out-of-band secret: it works for 10 minutes at most (ASVS 4.0.3 V2.7.2).
      linkMinutes: z
        .number()
        .int()
        .min(5, "At least 5 minutes.")
        .max(MOST.linkMinutes, `At most ${MOST.linkMinutes} minutes.`),
      selfSignUp: z.boolean(),
      domains: z
        .array(
          z
            .string()
            .trim()
            .toLowerCase()
            .regex(
              /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/,
              "Give domains like example.org, separated by commas.",
            ),
        )
        .max(50, "At most 50 domains."),
      signUpGroupId: z.union([z.uuid(), z.literal("")]),
      keepDays: z.number().int().min(90, "At least 90 days.").max(3_650, "At most 10 years."),
      /**
       * User types without administration rights also asked for multi-factor authentication after the emailed link
       * (decision 0034). Those with administration rights always are (ASVS 4.0.3 V4.3.1), so they are not listed.
       */
      checkTypes: z.array(z.string().min(1).max(60)).max(100).default([]),
    })
    .refine((s) => !s.selfSignUp || s.domains.length > 0, {
      message: "List at least one email domain for self sign-up.",
      path: ["domains"],
    }),
  /** Which unusual activity raises an alert, and who is told (docs/it/logs-and-alerts.md). */
  securityAlerts: securityAlertsSchema,
  catalogue: catalogueSchema,
  /** The colour schemes saved for every course (decision 0089), kept by people who can build courses. */
  courseLooks: courseLooksSchema,
  labels: labelsSchema,
  retention: retentionSchema,
  ai: aiSchema,
  help: helpSchema,
  /**
   * How the whole site looks (docs/features/skins.md): the skin chosen, and the skins the organisation has added
   * from description files. A skin holds no code; each is checked for readable colours before it can be kept.
   */
  skin: z
    .object({
      chosen: z.string().default("kanati/glass"),
      custom: z
        .array(skinFileSchema)
        .max(MOST_CUSTOM_SKINS, `A site can hold ${MOST_CUSTOM_SKINS} skins of its own. Remove one first.`)
        .default([]),
    })
    .superRefine((value, ctx) => {
      const ids = new Set<string>();
      for (const c of value.custom) {
        const problem =
          c.id.startsWith("kanati/") || BUILT_IN_SKINS.some((b) => b.id === c.id)
            ? "Ids starting kanati/ are kept for the built-in skins."
            : ids.has(c.id)
              ? `Two skins share the id ${c.id}.`
              : skinProblem(c.skin);
        if (problem) {
          ctx.addIssue({ code: "custom", path: ["custom"], message: `${c.name}: ${problem}` });
          return;
        }
        ids.add(c.id);
      }
      if (!ids.has(value.chosen) && !BUILT_IN_SKINS.some((b) => b.id === value.chosen))
        ctx.addIssue({ code: "custom", path: ["chosen"], message: "Choose a skin from the list." });
    }),
  /** Add-ons (docs/features/add-ons.md): which are switched on, and each one's own settings. */
  addons: addonsSettingsSchema,
  /** Install statistics (decision 32, docs/statistics.md): the weekly report to Kanati and the install number. */
  statistics: statisticsSchema,
  /**
   * Course purchases (decision 42), part of the Integrations package: the Payments settings, and each course's
   * price, kept outside the course's versions. Registered here, at one point, so preview, change history and undo
   * work as for every other setting. The Stripe key and webhook secret are never in either.
   */
  payments: paymentsSchema,
  coursePrices: coursePricesSchema,
  /**
   * Single sign-on (decision 44), part of the Integrations package: the site's sign-in connections. Registered here,
   * at one point, so preview, change history and undo work as for every other setting. Client secrets are never in it.
   */
  singleSignOn: singleSignOnSchema,
  /**
   * Webhooks (decision 45), part of the Integrations package: the other systems the site tells when something
   * happens. Registered here, at one point, so preview, change history and undo work as for every other setting.
   * Signing secrets are never in it.
   */
  webhooks: webhooksSchema,
  userTypes: z
    .object({
      custom: z
        .array(
          z.object({
            key: z.string().regex(/^type-[0-9a-f]{8}$/, "That user type could not be found."),
            label: z
              .string()
              .trim()
              .min(1, "Enter a name for the user type.")
              .max(40, "Keep the name under 40 characters."),
            description: z.string().trim().max(200, "Keep the description under 200 characters."),
            permissions: z
              .array(z.string().refine(isPermission, "Choose permissions from the list."))
              .transform((list) => [...new Set(list)] as Permission[]),
          }),
        )
        .max(50, "There can be at most 50 user types of your own."),
    })
    .superRefine((value, ctx) => {
      const taken = new Set(roleKeys.map((k) => roles[k].label.toLowerCase()));
      const keys = new Set<string>();
      for (const t of value.custom) {
        const name = t.label.toLowerCase();
        if (taken.has(name)) {
          ctx.addIssue({
            code: "custom",
            path: ["custom"],
            message: `There is already a user type called ${t.label}. Choose another name.`,
          });
          return;
        }
        if (keys.has(t.key)) {
          ctx.addIssue({ code: "custom", path: ["custom"], message: "Two user types share a key." });
          return;
        }
        taken.add(name);
        keys.add(t.key);
      }
    }),
} as const;

export type SettingKey = keyof typeof settingsSchema;
export type Settings = { [K in SettingKey]: z.infer<(typeof settingsSchema)[K]> };
export const settingKeys = Object.keys(settingsSchema) as SettingKey[];

export function isSettingKey(value: string): value is SettingKey {
  return Object.hasOwn(settingsSchema, value);
}

/** The sections shown on the Settings page. User types have their own page under People, with their own checks. */
export const siteSettingKeys = [
  "site",
  "branding",
  "welcome",
  "emailLook",
  "certificateLook",
  "fileStorage",
] as const satisfies readonly SettingKey[];
export type SiteSettingKey = (typeof siteSettingKeys)[number];
export function isSiteSettingKey(value: string): value is SiteSettingKey {
  return (siteSettingKeys as readonly string[]).includes(value);
}

export function defaultSettings(siteName = "Kanati LMS"): Settings {
  return {
    site: { name: siteName, supportEmail: "", updateCheck: true },
    branding: {
      primaryColour: "#B5D4F4",
      primaryTextColour: "#0C447C",
      logoKey: "",
      logoAlt: "",
      menuColour: "blue",
      tintFrame: true,
      pictureKey: "",
      pictureX: 50,
      pictureY: 50,
      faviconKey: "",
      faviconFromLogo: false,
    },
    emailLook: { branded: true, senderName: "", senderAddress: "" },
    certificateLook: { signerName: "", signerRole: "", signatureKey: "" },
    welcome: {
      heading: `Welcome to ${siteName}`,
      body: "Sign in to see the courses available to you.",
    },
    welcomeEmail: {
      subject: "Welcome to {site}",
      body: "Hello {firstName},\n\nYou now have an account on {site}. To sign in, enter this email address on the site and we will email you a link that signs you in. There is no password to remember.\n\nSign in to {site}:\n\n{signInLink}",
    },
    leadWelcomeEmail: {
      subject: "You are the group lead for {group} on {site}",
      body: "Hello {firstName},\n\nYou are now the group lead for {group} on {site}, the main contact for the group's learners. To sign in, enter this email address on the site and we will email you a link that signs you in. There is no password to remember.\n\nSign in to {site}:\n\n{signInLink}",
    },
    groupRules: { membership: "multiple" },
    groupManagers: { leadsManage: true },
    profileFields: { fields: [] },
    notifications: defaultNotifications(),
    claude: { on: false, context: "" },
    demo: { on: false },
    recordStore: { websites: [] },
    courseKit: defaultPackageChecks(),
    courseReview: defaultCourseReview(),
    fileStorage: { includedGb: null },
    emailLimit: { perDay: 1000 },
    sessions: {
      learnerDays: 30,
      staffHours: 12,
      learnerIdleMinutes: null,
      staffIdleMinutes: 30,
      linkMinutes: 10,
      selfSignUp: false,
      domains: [],
      signUpGroupId: "",
      keepDays: 730,
      checkTypes: [],
    },
    securityAlerts: defaultSecurityAlerts(),
    catalogue: defaultCatalogue(),
    courseLooks: defaultCourseLooks(),
    labels: defaultLabels(),
    retention: defaultRetention(),
    ai: defaultAi(),
    help: defaultHelp(),
    skin: defaultSkin(),
    addons: defaultAddons(),
    statistics: defaultStatistics(),
    payments: defaultPayments(),
    coursePrices: defaultCoursePrices(),
    singleSignOn: defaultSingleSignOn(),
    webhooks: defaultWebhooks(),
    userTypes: { custom: [] },
  };
}

/** Human labels for each field, used by the admin screens and change history. */
export const fieldLabels: Record<SettingKey, Record<string, string>> = {
  site: { name: "Site name", supportEmail: "Support email", updateCheck: "Check for new versions" },
  branding: {
    primaryColour: "Main colour",
    primaryTextColour: "Text colour on main colour",
    logoKey: "Logo",
    logoAlt: "Logo description",
    menuColour: "Menu colour",
    tintFrame: "Tint the menu and top bar",
    pictureKey: "Sign-in background picture",
    pictureX: "Focal point across (%)",
    pictureY: "Focal point down (%)",
    faviconKey: "Browser tab icon",
    faviconFromLogo: "Use the logo as the browser tab icon",
  },
  emailLook: {
    branded: "Logo and colour in emails",
    senderName: "Sender name",
    senderAddress: "Sender address",
  },
  certificateLook: { signerName: "Signed by", signerRole: "Their role", signatureKey: "Signature" },
  welcome: { heading: "Welcome heading", body: "Welcome text" },
  welcomeEmail: { subject: "Subject", body: "Text" },
  leadWelcomeEmail: { subject: "Subject", body: "Text" },
  groupRules: { membership: "People can be in" },
  groupManagers: { leadsManage: "Group leads manage their own group" },
  profileFields: { fields: "Profile fields" },
  notifications: {
    enrolled: "New course for you",
    dueSoon: "Due soon",
    overdue: "Overdue",
    stalled: "Nudge when someone stalls",
    examResult: "Exam result",
    certificate: "Certificate ready",
    certificateExpiring: "Certificate expiring",
    groupSummary: "Weekly group summary",
    reviewRequest: "Please review",
    reviewChanges: "Changes asked for",
    reviewApproved: "Approved, ready to publish",
    mention: "You were mentioned",
    adminSummary: "Weekly admin summary",
    signIn: "Sign-in link",
  },
  claude: { on: "Claude connections", context: "Your organisation's context" },
  demo: { on: "Demonstration site" },
  recordStore: { websites: "Other websites that may send learning records from a browser" },
  courseKit: {
    blockOnFailure: "Hold back packages that fail their checks",
    olderXapiLaunch: "Allow the older xAPI launch (credential in the launch address)",
  },
  courseReview: courseReviewLabels,
  fileStorage: { includedGb: "File storage your hosting plan includes (GB)" },
  emailLimit: { perDay: "Most automatic emails sent in a day" },
  sessions: {
    learnerDays: "Learners stay signed in for (days)",
    staffHours: "Staff stay signed in for (hours)",
    learnerIdleMinutes: "Sign learners out after (minutes without activity)",
    staffIdleMinutes: "Sign staff out after (minutes without activity)",
    linkMinutes: "A sign-in link works for (minutes)",
    selfSignUp: "People can sign themselves up",
    domains: "Email domains for self sign-up",
    signUpGroupId: "Group for people who sign themselves up",
    keepDays: "Keep sign-ins and learning time for (days)",
    checkTypes: "Multi-factor authentication (MFA) for",
  },
  securityAlerts: securityAlertsLabels,
  catalogue: { categories: "Categories", tags: "Tags" },
  courseLooks: courseLooksLabels,
  labels: {
    group: "Group",
    groupLead: "Group lead",
    learner: "Learner",
    course: "Course",
    certificate: "Certificate",
    exam: "Exam",
  },
  retention: {
    learning: "Learning records and certificates",
    unusedAccounts: "Accounts not used",
    emailLog: "Email log",
    examAnswers: "Exam answers",
    reviewComments: "Review comments",
    audit: "Audit log",
    purchases: "Purchase records",
  },
  ai: { on: "AI on", model: "Model" },
  help: {
    questions: "Questions",
    contactEmail: "Contact email",
    contactNote: "Contact note",
    tourOn: "First-visit tour",
    planOn: "A plan when starting a course",
    startersOn: "Getting-started courses",
    videosOn: "Kanati's videos in Help",
    requestsOn: "Help requests",
    answeredBy: "Who answers help requests",
    emailOn: "Support email shown",
    phoneOn: "Phone shown",
    phone: "Phone number",
    phoneHours: "Opening hours",
    chatOn: "Live chat",
    chatUrl: "Live chat link",
    forumOn: "Community forum",
    forumUrl: "Forum link",
  },
  skin: { chosen: "Skin", custom: "Skins added to this site" },
  addons: { on: "Add-ons switched on", settings: "Add-on settings", emails: "Add-on emails" },
  statistics: {
    on: "Send install statistics",
    more: "Share more",
    install: "Install number",
    confirmed: "Choices confirmed",
  },
  payments: paymentsLabels,
  coursePrices: coursePricesLabels,
  singleSignOn: singleSignOnLabels,
  webhooks: webhooksLabels,
  userTypes: { custom: "User types" },
};

export const sectionLabels: Record<SettingKey, string> = {
  site: "Site",
  branding: "Branding",
  emailLook: "Emails",
  certificateLook: "Certificates",
  welcome: "Welcome page",
  welcomeEmail: "Welcome email",
  leadWelcomeEmail: "Group lead's welcome email",
  groupRules: "Group rules",
  groupManagers: "Group managers",
  profileFields: "Profile fields",
  notifications: "Emails the site sends",
  claude: "Connect Claude",
  demo: "Demonstration site",
  recordStore: "Learning record store",
  courseKit: "Package checks",
  courseReview: "Review and sign-off",
  fileStorage: "File storage",
  emailLimit: "Daily email limit",
  sessions: "Sign-in and sessions",
  securityAlerts: "Security alerts",
  catalogue: "Categories and tags",
  courseLooks: "Saved colour schemes",
  labels: "Labels",
  retention: "Data retention",
  ai: "AI",
  help: "Help",
  skin: "Skins",
  addons: "Add-ons",
  statistics: "Install statistics",
  payments: "Payments",
  coursePrices: "Course prices",
  singleSignOn: "Single sign-on",
  webhooks: "Webhooks",
  userTypes: "User types",
};

export const membershipLabels = { multiple: "several groups", single: "one group only" } as const;

export type FieldChange = { field: string; label: string; before: unknown; after: unknown };

/** The fields that differ between two versions of a section. */
export function diffSection(key: SettingKey, before: object, after: object): FieldChange[] {
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  return Object.keys(fieldLabels[key])
    .filter((field) => JSON.stringify(b[field]) !== JSON.stringify(a[field]))
    .map((field) => ({ field, label: fieldLabels[key][field] ?? field, before: b[field], after: a[field] }));
}

const names = (list: readonly Permission[]) => list.map((p) => permissionLabels[p]).join(", ");

/** A change to the organisation's own user types, in words, for previews and the change history. */
export function describeUserTypesChange(
  before: readonly CustomType[],
  after: readonly CustomType[],
): string[] {
  const lines: string[] = [];
  for (const t of after) {
    const old = before.find((b) => b.key === t.key);
    if (!old) {
      lines.push(`Added ${t.label}${t.permissions.length ? `, able to: ${names(t.permissions)}` : ""}`);
      continue;
    }
    if (old.label !== t.label) lines.push(`Renamed ${old.label} to ${t.label}`);
    if (old.description !== t.description) lines.push(`${t.label}: description changed`);
    const gains = t.permissions.filter((p) => !old.permissions.includes(p));
    const loses = old.permissions.filter((p) => !t.permissions.includes(p));
    if (gains.length) lines.push(`${t.label}: gains ${names(gains)}`);
    if (loses.length) lines.push(`${t.label}: loses ${names(loses)}`);
  }
  for (const b of before) if (!after.some((t) => t.key === b.key)) lines.push(`Deleted ${b.label}`);
  return lines;
}
