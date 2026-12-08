/**
 * What an add-on's code is handed, and what it gives back (docs/add-ons/interface.md, decision 27). An add-on
 * imports this file as "kanati-lms/add-on" and nothing else of the product's but the shared screen parts
 * ("kanati-lms/screens"): the site's build refuses any other import of the product's own files.
 *
 * Types only, apart from the two helpers at the foot, so it can be loaded anywhere.
 */
import type { ComponentType } from "react";
import type { Access, AddonEvent, SettingValue } from "./addons";

export type { Access, AddonEvent, SettingValue };

/** Narrows a list to one course, one person or both. */
export type Filter = { courseId?: string; userId?: string };

export type PersonName = { id: string; name: string; userType: string; active: boolean };
export type PersonContact = {
  id: string;
  email: string;
  fields: { key: string; label: string; value: string }[];
};
export type GroupInfo = { id: string; name: string; memberIds: string[] };
export type CourseInfo = { id: string; title: string; published: boolean; archived: boolean };
export type CourseOutline = {
  id: string;
  title: string;
  description: string;
  cpdHours: number | null;
  parts: { title: string; items: { id: string; kind: string; title: string }[] }[];
};
export type EnrolmentInfo = {
  userId: string;
  courseId: string;
  /** active, completed, left or removed. */
  status: string;
  /** admin, group or self. */
  source: string;
  enrolledAt: string;
  dueAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
};
export type CompletionInfo = { userId: string; courseId: string; completedAt: string };
export type ResultInfo = {
  userId: string;
  courseId: string;
  /** The test within the course. */
  itemId: string;
  attempt: number;
  percent: number | null;
  passed: boolean | null;
  submittedAt: string;
  topics: { name: string; right: number; total: number }[];
};
/** A block of a published course's page, as an add-on reads it: the words, never the right answer. */
export type BlockContent =
  | { type: "heading" | "text"; text: string }
  | { type: "callout"; text: string; title: string; tone: string }
  | { type: "image"; alt: string; caption: string; description: string }
  /** A video inside a page: its caption and its transcript. */
  | { type: "video"; caption: string; transcript: string }
  /** A document inside a page: its caption and the file's name. */
  | { type: "document"; caption: string; fileName: string }
  /** A table: its caption, whether its first row is the column headings, and its rows of cells (decision 0078). */
  | { type: "table"; caption: string; header: boolean; rows: string[][] }
  | { type: "steps"; steps: { title: string; text: string }[] }
  | { type: "example"; title: string; steps: { text: string; key: boolean }[]; outcome: string }
  /** A quick question: the question and its answers, never which is right or what each answer says back. */
  | { type: "question"; text: string; options: string[] }
  /** A block from an add-on. Its data is there only when it is this add-on's own block. */
  | { type: "addon"; addon: string; key: string; data?: Record<string, unknown> };

/** An item of a published course, as an add-on reads it. Tests carry their title and nothing of their questions. */
export type ItemContent = { id: string; kind: string; title: string; required: boolean } & (
  | { kind: "page"; lead: string; blocks: BlockContent[] }
  | { kind: "video"; transcript: string }
  | { kind: "document"; description: string; fileName: string }
  | {
      kind:
        | "scorm"
        | "check"
        | "exam"
        | "scenario"
        | "example"
        | "slides"
        | "audio"
        | "evidence"
        | "live"
        | "form";
    }
);

/** A published course's whole content (access `courses.read`), never a test's questions or answers. */
export type CourseContent = Omit<CourseOutline, "parts"> & {
  outcomes: string[];
  parts: { title: string; intro: string; items: ItemContent[] }[];
};

/** A file in an add-on's own space (access `storage.own`). */
export type FileInfo = { name: string; type: string; size: number; updatedAt: string };

export type CertificateInfo = {
  id: string;
  number: string;
  userId: string;
  courseId: string | null;
  courseTitle: string;
  learnerName: string;
  completedAt: string;
  issuedAt: string;
  expiresAt: string | null;
};

/**
 * The one object an add-on's server code is handed. Every part is always there; using a part the add-on did not
 * ask for in `needs` throws an AddonAccessError and is written to the site's audit log. There is nothing here for
 * exam answers, the audit log, sign-in, notes or the site's settings, and there never will be.
 */
export interface AddonSite {
  /** The add-on itself, as its description file gives it. */
  readonly addon: { id: string; name: string; version: string };
  /** Its own settings: each value saved on its page in Add-ons, or the default from its description file. */
  readonly settings: Readonly<Record<string, SettingValue>>;
  readonly people: {
    /** people.names */
    names(): Promise<PersonName[]>;
    /** people.contact */
    contact(): Promise<PersonContact[]>;
  };
  readonly groups: {
    /** groups.read */
    list(): Promise<GroupInfo[]>;
  };
  readonly courses: {
    /** courses.read */
    list(): Promise<CourseInfo[]>;
    /** courses.read: the published course's parts and the items in each, or null when it is not published. */
    outline(courseId: string): Promise<CourseOutline | null>;
    /**
     * courses.read: the published course's whole content, each page's words included, or null when it is not
     * published. Never a test's questions or answers, and never which answer to a quick question is right.
     */
    content(courseId: string): Promise<CourseContent | null>;
    /** courses.read: what was set in this add-on's part of the Look stage for the published course, or null. */
    look(courseId: string, key: string): Promise<Record<string, unknown> | null>;
  };
  readonly enrolments: {
    /** enrolments.read */
    list(filter?: Filter): Promise<EnrolmentInfo[]>;
    /** enrolments.read: how far through the course the person is, 0 to 100, or null when they are not on it. */
    progress(courseId: string, userId: string): Promise<number | null>;
    /** enrolments.write: enrols the person on a published course. */
    enrol(courseId: string, userId: string): Promise<{ ok: boolean; message: string }>;
    /** enrolments.write: sets or clears the date the course is due, as a day (2027-02-01) or null. */
    setDue(courseId: string, userId: string, day: string | null): Promise<{ ok: boolean; message: string }>;
  };
  readonly completions: {
    /** completions.read */
    list(filter?: Filter): Promise<CompletionInfo[]>;
  };
  readonly results: {
    /** results.read: tests handed in, with the result by topic. Never the questions or the answers given. */
    list(filter?: Filter): Promise<ResultInfo[]>;
  };
  readonly certificates: {
    /** certificates.read */
    list(filter?: Filter): Promise<CertificateInfo[]>;
  };
  readonly email: {
    /**
     * email.send: queues one email to a person on the site, through the site's email queue. {name}, {firstName}
     * and {site} in the subject or text are filled in.
     */
    send(
      message:
        | { to: string; subject: string; text: string }
        /**
         * One of the emails it lists in Notifications (the `email` place), in the wording the site keeps for it,
         * with its own details filled in. Refused while that email is switched off.
         */
        | { to: string; email: string; values?: Record<string, string | number> },
    ): Promise<{ ok: boolean; message: string }>;
  };
  readonly storage: {
    /** storage.own: the add-on's own records, by key. No other add-on can reach them. */
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
    remove(key: string): Promise<void>;
    /** The keys it holds, optionally those starting with `prefix`. */
    keys(prefix?: string): Promise<string[]>;
  };
  readonly files: {
    /**
     * storage.own: files in the add-on's own space in the site's file storage. A name of up to 100 letters, digits
     * and `. - _`; a file of up to 5 MB; up to 50 MB and 500 files in all. Putting a name again replaces it.
     */
    put(name: string, bytes: Uint8Array | string, type: string): Promise<void>;
    get(name: string): Promise<{ bytes: Uint8Array; type: string; size: number } | null>;
    remove(name: string): Promise<void>;
    list(): Promise<FileInfo[]>;
  };
  /** Contacts one of the https addresses in its `sends`, and nowhere else. */
  fetch(address: string, init?: RequestInit): Promise<Response>;
}

/** Thrown when an add-on uses something it did not ask for, or contacts an address it did not declare. */
export class AddonAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AddonAccessError";
  }
}

/** Who is looking at a page or pressing a button. */
export type Viewer = { id: string };
/** What an action gives back: one line the page shows, and optionally a link beside it. */
export type ActionResult = { ok: boolean; message: string; link?: { label: string; href: string } };

/** A page an add-on adds: what it loads, and what it does when its form is sent. */
export type AddonPage = {
  /** The page's data. Whatever it returns must be plain data (it is sent to the browser as JSON). */
  load?(site: AddonSite, at: { viewer: Viewer; query: Record<string, string> }): Promise<unknown>;
  /** Called when a form on the page is sent. */
  act?(site: AddonSite, at: { viewer: Viewer; form: Record<string, string> }): Promise<ActionResult>;
};

/** What each event tells an add-on: ids only. What they refer to is read through the access it has. */
export type EventDetails = {
  "course.completed": { userId: string; courseId: string };
  "certificate.issued": { userId: string; courseId: string; certificateId: string };
  "enrolment.created": { userId: string; courseId: string };
  "person.added": { userId: string };
  "exam.submitted": { userId: string; courseId: string; itemId: string; attemptId: string };
};

export type DashboardPanel = { load(site: AddonSite, at: { viewer: Viewer }): Promise<unknown> };
export type RecordAction = {
  run(site: AddonSite, at: { viewer: Viewer; courseId: string }): Promise<ActionResult>;
};

/** A cell of a report: text, a number, or nothing. */
export type ReportCell = string | number | null;
/** The filters of Reports a report can use. */
export type ReportFilter = "course" | "group" | "dates" | "search";
/** What a report's filters were set to: an empty text for each one not set. */
export type ReportFilters = { courseId: string; groupId: string; from: string; to: string; q: string };
/**
 * One row of a report: a cell for each column, by the column's key. `courseId`, `userId` and `date` (ISO), when
 * given, are what the course, group and date filters go by; they are shown only if a column has that key.
 */
export type ReportRow = Record<string, ReportCell> & { courseId?: string; userId?: string; date?: string };

/** A report in Reports (the `report` place). The product draws it, filters it and makes its spreadsheet. */
export type AddonReport = {
  /** One sentence on what the report shows. */
  purpose?: string;
  /** Its columns, in order. `unit` is one of number, percent, date, hours or people. */
  columns: { key: string; label: string; description?: string; unit?: string }[];
  /** The filters it offers. Course, group and dates go by each row's `courseId`, `userId` and `date`. */
  filters?: ReportFilter[];
  /** Its rows, up to 10,000. `filters` is handed over so it can read less; the product applies them either way. */
  rows(site: AddonSite, at: { viewer: Viewer; filters: ReportFilters }): Promise<ReportRow[]>;
};

/** An email it lists in Notifications (the `email` place): its standard wording, which an administrator may change. */
export type AddonEmail = {
  /** One line on what it is. */
  about: string;
  /** When it is sent, in a few words. */
  when: string;
  /** Up to 150 characters. */
  subject: string;
  /** Up to 5,000 characters. */
  text: string;
  /**
   * Its own details, by name, with a few words on each, which it fills in when it sends. Every email can also use
   * {name}, {firstName}, {site} and {signInLink}.
   */
  placeholders?: Record<string, string>;
};

/** The default export of an add-on's entry file: its server code, one named part for each place it adds to. */
export type AddonServer = {
  /** page.admin, for the one without a key. */
  adminPage?: AddonPage;
  /** page.admin, by key, for each with one. */
  adminPages?: Record<string, AddonPage>;
  /** page.learner, for the one without a key. */
  learnerPage?: AddonPage;
  /** page.learner, by key. */
  learnerPages?: Record<string, AddonPage>;
  /** dashboard.panel: the panel's data, for the one without a key. */
  dashboardPanel?: DashboardPanel;
  /** dashboard.panel, by key. */
  dashboardPanels?: Record<string, DashboardPanel>;
  /** record.action: run when a learner presses its button on a finished course in their Record. */
  recordAction?: RecordAction;
  /** record.action, by key. */
  recordActions?: Record<string, RecordAction>;
  /** report, by key. */
  reports?: Record<string, AddonReport>;
  /** email, by key. */
  emails?: Record<string, AddonEmail>;
  /** event: one function for each event it acts on. */
  events?: { [E in AddonEvent]?: (site: AddonSite, event: EventDetails[E]) => Promise<void> };
};

/** What a page's screen is given: its data, and the result of the form just sent, if any. */
export type PageProps = { data: unknown; result?: ActionResult };

/** What a course block's editing form is given in the course builder. */
export type BlockEditProps = {
  /** What the author has set so far: a plain object, up to 20,000 characters as JSON. */
  data: Record<string, unknown>;
  /** Hands back the whole of the block's data each time something changes. */
  onChange(data: Record<string, unknown>): void;
  /** True when the course cannot be changed now (in review, or the person may only look). */
  disabled: boolean;
  /** A prefix for the ids of its fields, unique on the page, so labels find their fields. */
  idPrefix: string;
};

/** A new kind of block (the `course.block` place): its editing form and how learners see it. */
export type AddonBlock = {
  /** The data a block starts with when the author adds it. */
  blank?: Record<string, unknown>;
  Edit: ComponentType<BlockEditProps>;
  View: ComponentType<{ data: Record<string, unknown> }>;
};

/** Something in the course builder's Look stage (the `course.look` place), kept with the course. */
export type AddonLook = { Edit: ComponentType<BlockEditProps> };

/** The default export of an add-on's screens file: a React component for each thing it draws. */
export type AddonScreens = {
  AdminPage?: ComponentType<PageProps>;
  AdminPages?: Record<string, ComponentType<PageProps>>;
  LearnerPage?: ComponentType<PageProps>;
  LearnerPages?: Record<string, ComponentType<PageProps>>;
  DashboardPanel?: ComponentType<{ data: unknown }>;
  DashboardPanels?: Record<string, ComponentType<{ data: unknown }>>;
  /** course.block, by key. */
  Blocks?: Record<string, AddonBlock>;
  /** course.look, by key. */
  Looks?: Record<string, AddonLook>;
};

/** Checks the shape of an entry file's export as it is written. */
export const defineAddon = (server: AddonServer): AddonServer => server;
/** Checks the shape of a screens file's export as it is written. */
export const defineScreens = (screens: AddonScreens): AddonScreens => screens;
