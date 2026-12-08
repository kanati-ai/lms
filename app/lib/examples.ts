import { type LearningCourse, minutesLeft } from "~/config/learner-pages";

// Example content for screens whose features are not built yet. Shown with an "Example content" label.
export type ExampleCourse = {
  id: string;
  title: string;
  minutes: number;
  type: "Course" | "Test" | "Learning path";
  progress: number;
  status: "Not started" | "In progress" | "Complete" | "Due soon" | "Overdue";
  due?: string;
  tint: string;
};

export const exampleCourses: ExampleCourse[] = [
  {
    id: "health-safety",
    title: "Health and safety essentials",
    minutes: 45,
    type: "Course",
    progress: 60,
    status: "In progress",
    tint: "#DCEBFA",
  },
  {
    id: "fire-safety",
    title: "Fire safety",
    minutes: 30,
    type: "Course",
    progress: 0,
    status: "Due soon",
    due: "Due Friday",
    tint: "#FBE7DD",
  },
  {
    id: "manual-handling",
    title: "Manual handling",
    minutes: 25,
    type: "Course",
    progress: 10,
    status: "Overdue",
    due: "Overdue",
    tint: "#E3F3EA",
  },
  {
    id: "first-aid",
    title: "First aid awareness",
    minutes: 40,
    type: "Course",
    progress: 0,
    status: "Not started",
    tint: "#EEE9FB",
  },
  {
    id: "data-protection",
    title: "Data protection basics",
    minutes: 20,
    type: "Course",
    progress: 100,
    status: "Complete",
    tint: "#FFF3D6",
  },
  {
    id: "knowledge-check",
    title: "Annual knowledge check",
    minutes: 15,
    type: "Test",
    progress: 0,
    status: "Not started",
    tint: "#E6EEF5",
  },
  {
    id: "new-starter",
    title: "New starter programme",
    minutes: 120,
    type: "Learning path",
    progress: 25,
    status: "In progress",
    tint: "#F3E3EC",
  },
  {
    id: "equality",
    title: "Equality and inclusion",
    minutes: 30,
    type: "Course",
    progress: 0,
    status: "Not started",
    tint: "#DFF2F0",
  },
];

export const exampleCertificates = [
  {
    id: "data-protection",
    title: "Data protection basics",
    issued: "14 October 2026",
    expires: "14 October 2027",
    cpdHours: 1,
  },
  {
    id: "site-induction",
    title: "Site induction",
    issued: "2 September 2026",
    expires: "No expiry",
    cpdHours: null,
  },
];

const DAY = 86_400_000;

/**
 * The example courses as Learning and Home show a person's own: each with ten parts, the overdue one due three
 * days ago and the one due soon in four days. Every one opens the example course.
 */
export function exampleLearning(
  now: Date,
): (LearningCourse & { minutes: number; type: ExampleCourse["type"] })[] {
  return exampleCourses.map((c, i) => {
    const requiredTotal = 10;
    const requiredDone = Math.round(c.progress / 10);
    return {
      courseId: c.id,
      title: c.title,
      shortName: "",
      icon: null,
      status: c.status,
      percent: c.progress,
      requiredDone,
      requiredTotal,
      partsDone: requiredDone,
      partsTotal: requiredTotal,
      partsUnit: "part" as const,
      started: c.progress > 0,
      minutesLeft: minutesLeft(c.minutes, requiredDone, requiredTotal),
      due:
        c.status === "Overdue"
          ? new Date(now.getTime() - 3 * DAY).toISOString()
          : c.due
            ? new Date(now.getTime() + 4 * DAY).toISOString()
            : null,
      // Assigned one a week, the first one longest ago.
      enrolledAt: new Date(now.getTime() - (60 - i * 7) * DAY).toISOString(),
      minutes: c.minutes,
      type: c.type,
    };
  });
}
