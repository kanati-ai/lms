/**
 * User types (roles) and what each may do. Least privilege: each staff type gets only what its work needs.
 * Six user types are built in; administrators can add their own in the configuration model (`userTypes`).
 * Shared by the admin screens and, later, the AI assistant (which acts with the signed-in person's rights).
 */
export const permissions = [
  "settings.manage",
  "people.manage",
  "groups.manage",
  "courses.manage",
  "courses.review",
  "reports.view",
  "audit.view",
  /** Course purchases (decision 42): the purchases list, its download and the payment rows under Actions. */
  "purchases.view",
] as const;
export type Permission = (typeof permissions)[number];

/** The Integrations package's permissions (decision 42): shown and offered only where the hosting switches it on. */
export const integrationPermissions: readonly Permission[] = ["purchases.view"];

/** The permissions a site shows and offers; without the Integrations package its permissions are left out. */
export function shownPermissions(integrations: boolean): Permission[] {
  return permissions.filter((p) => integrations || !integrationPermissions.includes(p));
}

export function isPermission(value: string): value is Permission {
  return (permissions as readonly string[]).includes(value);
}

/** Labels for the permissions matrix and change history. */
export const permissionLabels: Record<Permission, string> = {
  "settings.manage": "Change settings and branding",
  "people.manage": "Manage people and user types",
  "groups.manage": "Manage groups",
  "courses.manage": "Build and edit courses",
  "courses.review": "Review draft courses",
  "reports.view": "See reports",
  "audit.view": "See the audit log",
  "purchases.view": "See purchases",
};

export const roles = {
  admin: {
    label: "Administrator",
    description: "Everything, including settings and who has which user type.",
    permissions: [...permissions] as Permission[],
  },
  "content-manager": {
    label: "Content manager",
    description: "Builds courses and runs their review rounds.",
    permissions: ["courses.manage", "courses.review"] as Permission[],
  },
  reviewer: {
    label: "Reviewer",
    description: "Reviews draft courses and leaves comments. Sees nothing else in administration.",
    permissions: ["courses.review"] as Permission[],
  },
  reporter: {
    label: "Reporter",
    description: "Sees progress and results reports.",
    permissions: ["reports.view"] as Permission[],
  },
  "group-manager": {
    label: "Group manager",
    description:
      "Manages the people in the groups they look after, and sees their progress and reports. Nothing else in administration.",
    permissions: [] as Permission[],
  },
  /**
   * For demonstration sites only (docs/features/demo-site.md): sees every administration page and can try the
   * content, but app/config/demo.ts refuses every setting, email, deletion and personal-data download, and it can
   * give and change only learners. Offered, and given any access, only while the site is a demonstration site.
   */
  "demo-admin": {
    label: "Demo administrator",
    description:
      "For a demonstration site: sees every page and can try courses, groups and learners, but cannot change settings, send email, delete people or download personal data.",
    permissions: [...permissions] as Permission[],
  },
  learner: {
    label: "Learner",
    description: "Takes courses. No access to administration.",
    permissions: [] as Permission[],
  },
} as const;

export type Role = keyof typeof roles;
export const roleKeys = Object.keys(roles) as Role[];

export function isRole(value: string | null | undefined): value is Role {
  return Boolean(value) && Object.hasOwn(roles, value as string);
}

export const DEMO_ADMIN = "demo-admin";

/** A user type an administrator has added. Its key is made by the LMS, never typed. */
export type CustomType = { key: string; label: string; description: string; permissions: Permission[] };

export type UserType = CustomType & { builtIn: boolean };

/**
 * The user types that can be given: every one, except the Demo administrator on a site that is not a demonstration
 * site.
 */
export function offeredUserTypes(custom: readonly CustomType[], demoSite: boolean): UserType[] {
  return allUserTypes(custom).filter((t) => demoSite || t.key !== DEMO_ADMIN);
}

/** Built-in user types first, then the organisation's own, in the order they were added. */
export function allUserTypes(custom: readonly CustomType[]): UserType[] {
  return [
    ...roleKeys.map((key) => ({
      key,
      ...roles[key],
      permissions: [...roles[key].permissions],
      builtIn: true,
    })),
    ...custom.map((t) => ({ ...t, builtIn: false })),
  ];
}

/** The user type a stored value refers to. Anything unknown, or a type since deleted, is a learner. */
export function userTypeOf(value: string | null | undefined, custom: readonly CustomType[] = []): UserType {
  const types = allUserTypes(custom);
  return types.find((t) => t.key === value) ?? (types.find((t) => t.key === "learner") as UserType);
}

export function isUserType(value: string, custom: readonly CustomType[]): boolean {
  return allUserTypes(custom).some((t) => t.key === value);
}

export function can(
  role: string | null | undefined,
  permission: Permission,
  custom: readonly CustomType[] = [],
): boolean {
  return userTypeOf(role, custom).permissions.includes(permission);
}

/** Staff are anyone with at least one administration permission. */
export function isStaff(role: string | null | undefined, custom: readonly CustomType[] = []): boolean {
  return userTypeOf(role, custom).permissions.length > 0;
}

/** True when every permission in `wanted` is one the actor holds: nobody can hand out more than they have. */
export function within(actor: readonly Permission[], wanted: readonly Permission[]): boolean {
  return wanted.every((p) => actor.includes(p));
}

/** What changes for someone moving from one user type to another. */
export function permissionChange(from: readonly Permission[], to: readonly Permission[]) {
  return {
    gains: to.filter((p) => !from.includes(p)),
    loses: from.filter((p) => !to.includes(p)),
  };
}

/**
 * Least privilege for changes to user types: every type added, changed or deleted must hold only
 * permissions the actor holds, before and after, so nobody can widen a type beyond their own rights.
 */
export function typesChangeAllowed(
  actor: readonly Permission[],
  before: readonly CustomType[],
  after: readonly CustomType[],
): boolean {
  const keys = new Set([...before, ...after].map((t) => t.key));
  for (const key of keys) {
    const b = before.find((t) => t.key === key);
    const a = after.find((t) => t.key === key);
    if (JSON.stringify(b) === JSON.stringify(a)) continue;
    if (!within(actor, [...(b?.permissions ?? []), ...(a?.permissions ?? [])])) return false;
  }
  return true;
}
