import { describe, expect, it } from "vitest";
import { blankCourse, type Course, type Item, newItem } from "~/config/course-model";
import { readyQuestions, sharedQuestions } from "~/config/course-stages";
import {
  drawExam,
  mayStart,
  present,
  scoreExam,
  showsAnswers,
  timeAllowed,
  warningAt,
} from "~/config/exam-engine";
import { fastCorrect, sharedIsFlagged } from "~/config/integrity";
import { drawFollowUp, followUpSchedule } from "~/config/learner-plan";
import { markPractice } from "~/config/practice";
import { blankQuestion, mark, type Question, questionProblems, rowToQuestion } from "~/config/questions";

/** Area D, questions, checks and exams: the rules decided in plain code (docs/testing/rules.json). */

const fixed = () => 0.42;
function single(o: Partial<Question> = {}): Question {
  return {
    ...blankQuestion("single"),
    text: "Which is right?",
    options: [
      { id: "right", text: "Right", correct: true, feedback: "Because it is." },
      { id: "wrong", text: "Wrong", correct: false, feedback: "Not this one." },
      { id: "other", text: "Other", correct: false, feedback: "" },
    ],
    ...o,
  } as Question;
}

describe("D1 each question format is marked by its own rule", () => {
  it("D1 the right answer to a single-choice question: full points", () => {
    expect(mark(single({ points: 2 }), { format: "single", optionId: "right" })).toMatchObject({
      correct: true,
      score: 2,
    });
  });
  it("D1 a wrong answer: no points", () => {
    expect(mark(single(), { format: "single", optionId: "wrong" })).toMatchObject({
      correct: false,
      score: 0,
    });
  });
  it("D1 an answer in another format's shape: no points", () => {
    expect(mark(single(), { format: "truefalse", answer: true })).toMatchObject({ correct: false, score: 0 });
  });
  it("D1 a multiple-choice answer with every right option and no wrong one: full points; one right missed: not correct", () => {
    const q = {
      ...blankQuestion("multiple"),
      text: "Pick",
      options: [
        { id: "a", text: "A", correct: true, feedback: "" },
        { id: "b", text: "B", correct: true, feedback: "" },
        { id: "c", text: "C", correct: false, feedback: "" },
      ],
    } as Question;
    expect(mark(q, { format: "multiple", optionIds: ["a", "b"] })).toMatchObject({ correct: true, score: 1 });
    expect(mark(q, { format: "multiple", optionIds: ["a"] }).correct).toBe(false);
  });
  it("D1 a format that gives part marks, half right: half the points, and not counted as correct", () => {
    const q = {
      ...blankQuestion("matching"),
      text: "Match",
      points: 4,
      scoring: "partial",
      pairs: [
        { id: "p1", left: "1", right: "A" },
        { id: "p2", left: "2", right: "B" },
      ],
    } as Question;
    expect(mark(q, { format: "matching", matches: { p1: "p1", p2: "p1" } })).toMatchObject({
      correct: false,
      score: 2,
    });
  });
  it("D1 each other format (true or false, gaps, matching, putting in order): right when every part is right", () => {
    const tf = { ...blankQuestion("truefalse"), text: "True?", answer: true } as Question;
    expect(mark(tf, { format: "truefalse", answer: true }).correct).toBe(true);
    const gap = {
      ...blankQuestion("gap"),
      sentence: "A ___ and a ___.",
      gaps: [
        { id: "g1", accepted: ["cat"], choices: [], caseSensitive: false },
        { id: "g2", accepted: ["dog"], choices: [], caseSensitive: false },
      ],
    } as Question;
    expect(mark(gap, { format: "gap", answers: ["cat", "dog"] }).correct).toBe(true);
    expect(mark(gap, { format: "gap", answers: ["cat", "cow"] }).correct).toBe(false);
    const match = {
      ...blankQuestion("matching"),
      text: "Match",
      scoring: "all",
      pairs: [
        { id: "p1", left: "1", right: "A" },
        { id: "p2", left: "2", right: "B" },
      ],
    } as Question;
    expect(mark(match, { format: "matching", matches: { p1: "p1", p2: "p2" } }).correct).toBe(true);
    const order = {
      ...blankQuestion("order"),
      text: "Order",
      steps: [
        { id: "s1", text: "1" },
        { id: "s2", text: "2" },
        { id: "s3", text: "3" },
      ],
    } as Question;
    expect(mark(order, { format: "order", stepIds: ["s1", "s2", "s3"] }).correct).toBe(true);
    expect(mark(order, { format: "order", stepIds: ["s2", "s1", "s3"] }).correct).toBe(false);
  });
});

/** A drawn paper of single-choice questions, each with its topic and outcome, and answers right or wrong. */
function paper(rows: { topic?: string; outcome?: string; right: boolean }[]) {
  const drawn = rows.map((r, i) => {
    const content = single({ topic: r.topic ?? "", outcome: r.outcome ?? "" });
    return {
      questionId: `q${i}`,
      version: 1,
      topic: r.topic ?? "",
      outcome: r.outcome ?? "",
      content,
      ...present(content, fixed),
    };
  });
  const answers = Object.fromEntries(
    rows.map((r, i) => [`q${i}`, { format: "single", optionId: r.right ? "right" : "wrong" }]),
  );
  return { drawn: drawn as never, answers: answers as never };
}

describe("D2 an exam's score, pass or fail and results by topic and outcome come from the marked answers", () => {
  it("D2 6 of 10 points against a pass mark of 60: passed; 5 of 10: failed", () => {
    const six = paper(Array.from({ length: 10 }, (_, i) => ({ right: i < 6 })));
    const five = paper(Array.from({ length: 10 }, (_, i) => ({ right: i < 5 })));
    expect(scoreExam(six.drawn, six.answers, 60).passed).toBe(true);
    expect(scoreExam(five.drawn, five.answers, 60).passed).toBe(false);
  });
  it("D2 results by topic add up each topic's questions and no other's", () => {
    const p = paper([
      { topic: "Ladders", right: true },
      { topic: "Ladders", right: false },
      { topic: "Pipes", right: true },
    ]);
    const topics = scoreExam(p.drawn, p.answers, 50).topics;
    expect(topics.find((t) => t.name === "Ladders")).toMatchObject({ right: 1, total: 2 });
    expect(topics.find((t) => t.name === "Pipes")).toMatchObject({ right: 1, total: 1 });
  });
  it("D2 a paper that passes overall but misses one outcome's own pass mark: failed", () => {
    const p = paper([
      { outcome: "Safety", right: false },
      { outcome: "Safety", right: true },
      { outcome: "Tools", right: true },
      { outcome: "Tools", right: true },
    ]);
    expect(scoreExam(p.drawn, p.answers, 70).passed).toBe(true);
    expect(scoreExam(p.drawn, p.answers, 70, [{ outcome: "Safety", mark: 80 }]).passed).toBe(false);
  });
  it("D2 an outcome with its own pass mark that the paper drew no questions for: not held against the attempt", () => {
    const p = paper([
      { outcome: "Tools", right: true },
      { outcome: "Tools", right: true },
    ]);
    expect(scoreExam(p.drawn, p.answers, 70, [{ outcome: "Safety", mark: 80 }]).passed).toBe(true);
  });
});

describe("D3 an exam paper takes the set number of ready questions from each bank and topic, at random, never twice", () => {
  const pool = (n: number, prefix = "q") =>
    Array.from({ length: n }, (_, i) => ({
      id: `${prefix}${i}`,
      version: 1,
      topic: "Pipes",
      content: single({ topic: "Pipes" }),
    }));
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  it("D3 a plan asking for 3 questions from a topic holding 10 ready ones: 3 are drawn, all different", () => {
    const r = drawExam(
      { plan: [{ id: "row1", bankId: "b", topic: "Pipes", count: 3 }], shuffleQuestions: true },
      { row1: pool(10) },
      random,
    );
    expect(new Set(r.drawn.map((d) => d.questionId)).size).toBe(3);
  });
  it("D3 two rows of the plan drawing from the same bank: no question appears twice on the paper", () => {
    const shared = pool(6);
    const r = drawExam(
      {
        plan: [
          { id: "row1", bankId: "b", topic: "", count: 3 },
          { id: "row2", bankId: "b", topic: "", count: 3 },
        ],
        shuffleQuestions: true,
      },
      { row1: shared, row2: shared },
      random,
    );
    expect(new Set(r.drawn.map((d) => d.questionId)).size).toBe(r.drawn.length);
  });
  it("D3 a row asking for 5 where only 3 are ready: the 3 are drawn and the shortfall is reported", () => {
    const r = drawExam(
      { plan: [{ id: "row1", bankId: "b", topic: "Pipes", count: 5 }], shuffleQuestions: true },
      { row1: pool(3) },
      random,
    );
    expect(r.drawn).toHaveLength(3);
    expect(r.shortfalls).toEqual([{ rowId: "row1", topic: "Pipes", wanted: 5, available: 3 }]);
  });
  it("D3 a question still in draft: never drawn", () => {
    const banks = [
      {
        id: "b",
        title: "B",
        questions: [
          { topic: "Pipes", status: "ready" },
          { topic: "Pipes", status: "draft" },
        ],
      },
    ];
    expect(readyQuestions(banks, "b", "Pipes")).toBe(1);
  });
  it("D3 questions the person has seen before: drawn only when the others run out", () => {
    const seen = new Set(["q0", "q1", "q2"]);
    const r = drawExam(
      { plan: [{ id: "row1", bankId: "b", topic: "", count: 3 }], shuffleQuestions: true },
      { row1: pool(5) },
      random,
      seen,
    );
    expect(r.drawn.filter((d) => seen.has(d.questionId))).toHaveLength(1);
  });
});

describe("D4 a new attempt may start only within the limit and after the wait, and never once passed", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const handedIn = (hoursAgo: number, passed = false) => ({
    submitted: true,
    passed,
    submittedAt: new Date(now.getTime() - hoursAgo * 3_600_000),
  });
  it("D4 the exam already passed: no new attempt", () => {
    expect(mayStart({ attempts: null, waitHours: 0 }, [handedIn(100, true)], now).ok).toBe(false);
  });
  it("D4 two attempts allowed and two handed in: no new attempt", () => {
    expect(mayStart({ attempts: 2, waitHours: 0 }, [handedIn(100), handedIn(50)], now).ok).toBe(false);
  });
  it("D4 a wait of 24 hours, 23 hours after handing in: not yet, with the time it opens; after 25 hours: allowed", () => {
    const soon = mayStart({ attempts: null, waitHours: 24 }, [handedIn(23)], now);
    expect(soon.ok).toBe(false);
    expect((soon as { from?: Date }).from?.toISOString()).toBe(
      new Date(now.getTime() + 3_600_000).toISOString(),
    );
    expect(mayStart({ attempts: null, waitHours: 24 }, [handedIn(25)], now).ok).toBe(true);
  });
  it("D4 no limit on attempts and no wait: allowed", () => {
    expect(mayStart({ attempts: null, waitHours: 0 }, [handedIn(1), handedIn(0.5)], now).ok).toBe(true);
  });
  it("D4 a free retake waiting: allowed although the exam was passed, and without the wait", () => {
    expect(mayStart({ attempts: null, waitHours: 24 }, [handedIn(1, true)], now, true).ok).toBe(true);
  });
});

describe("D5 the time allowed includes any adjustment; the warning comes 5 minutes before the end, or halfway", () => {
  it("D5 60 minutes with 25 per cent extra time: 75 minutes", () => {
    expect(timeAllowed(60, { extraPercent: 25, noLimit: false })).toBe(75 * 60);
  });
  it("D5 an adjustment of no time limit: no limit", () => {
    expect(timeAllowed(60, { extraPercent: 0, noLimit: true })).toBeNull();
  });
  it("D5 an exam with no time limit: none, whatever the adjustment", () => {
    expect(timeAllowed(null, { extraPercent: 25, noLimit: false })).toBeNull();
  });
  it("D5 a 60-minute exam: the warning comes at 55 minutes", () => {
    expect(3600 - warningAt(3600)).toBe(55 * 60);
  });
  it("D5 a 6-minute exam: the warning comes at 3 minutes", () => {
    expect(360 - warningAt(360)).toBe(3 * 60);
  });
});

describe("D6 questions are shown without their answers; answers afterwards only as the exam is set", () => {
  it("D6 a single-choice question as sent to the learner: its options carry no mark of which is right", () => {
    const { presented } = present(single(), fixed);
    expect(JSON.stringify(presented)).not.toMatch(/correct|feedback/);
  });
  it("D6 a matching question as sent: the pairs are not given", () => {
    const q = {
      ...blankQuestion("matching"),
      text: "Match",
      pairs: [
        { id: "p1", left: "Hammer", right: "Nail" },
        { id: "p2", left: "Saw", right: "Wood" },
      ],
    } as Question;
    const { presented, matchKey } = present(q, fixed);
    const items = (presented as { items: { id: string }[] }).items;
    const matches = (presented as { matches: { id: string }[] }).matches;
    expect(JSON.stringify(presented)).not.toContain("pairs");
    // What links each item to its match is held back on the server.
    expect(matches.every((m) => !items.some((i) => i.id === m.id))).toBe(true);
    expect(Object.keys(matchKey).length).toBeGreaterThan(0);
  });
  it("D6 an exam not set to show answers: never shown", () => {
    expect(showsAnswers({ feedback: "topics", answersWhen: "each", attempts: 3 }, { passed: true }, 1)).toBe(
      false,
    );
  });
  it("D6 set to show them after each attempt: shown after a failed first attempt", () => {
    expect(
      showsAnswers({ feedback: "answers", answersWhen: "each", attempts: 3 }, { passed: false }, 1),
    ).toBe(true);
  });
  it("D6 set to show them at the end: not after a failed attempt with attempts left; shown once passed, or every attempt used", () => {
    const item = { feedback: "answers" as const, answersWhen: "final" as const, attempts: 3 };
    expect(showsAnswers(item, { passed: false }, 1)).toBe(false);
    expect(showsAnswers(item, { passed: true }, 1)).toBe(true);
    expect(showsAnswers(item, { passed: false }, 3)).toBe(true);
  });
});

describe("D7 a practice question shows the right answer only after the set number of wrong tries", () => {
  it("D7 a first wrong try: the right answer is not shown", () => {
    expect(markPractice(single(), { format: "single", optionId: "wrong" }, 1).answer).toBeFalsy();
  });
  it("D7 a second wrong try: it is shown", () => {
    expect(markPractice(single(), { format: "single", optionId: "wrong" }, 2).answer?.optionId).toBe("right");
  });
  it("D7 a right answer on any try: it is shown, with why", () => {
    const m = markPractice(single(), { format: "single", optionId: "right" }, 1);
    expect(m.answer?.optionId).toBe("right");
    expect(m.answer?.reason).toBe("Because it is.");
  });
});

describe("D8 a check that reveals answers and an exam in the same course are flagged when they can share questions", () => {
  const course = (items: Item[]) =>
    ({
      ...blankCourse("D8"),
      modules: [{ ...(blankCourse().modules[0] as Course["modules"][number]), items }],
    }) as Course;
  const exam = (bankId: string, topic: string) =>
    ({ ...newItem("exam", "Final exam"), plan: [{ id: "row-1", bankId, topic, count: 2 }] }) as Item;
  const banks = [
    {
      id: "bank-a",
      questions: [
        { id: "qa1", topic: "Pipes" },
        { id: "qa2", topic: "Pipes" },
      ],
    },
    { id: "bank-b", questions: [{ id: "qb1", topic: "Ladders" }] },
  ];
  it("D8 a knowledge check and an exam drawing from the same bank and topic: each is named as sharing with the other", () => {
    const check = { ...newItem("check", "Practice"), mode: "draw", bankId: "bank-a", topic: "Pipes" } as Item;
    const e = exam("bank-a", "Pipes");
    const out = sharedQuestions(course([check, e]), banks);
    expect(out[check.id]).toEqual(["Final exam"]);
    expect(out[e.id]).toEqual(["Practice"]);
  });
  it("D8 a knowledge check of chosen questions from the exam's bank: named", () => {
    const check = { ...newItem("check", "Chosen"), mode: "chosen", questionIds: ["qa1"] } as Item;
    expect(sharedQuestions(course([check, exam("bank-a", "")]), banks)[check.id]).toEqual(["Final exam"]);
  });
  it("D8 a knowledge check and an exam on different banks: nothing is named", () => {
    const check = { ...newItem("check", "Other"), mode: "draw", bankId: "bank-b", topic: "" } as Item;
    expect(sharedQuestions(course([check, exam("bank-a", "")]), banks)).toEqual({});
  });
});

describe("D9 an attempt is flagged for shared wrong answers or for fast right answers", () => {
  it("D9 4 identical wrong answers out of 5 wrong: flagged", () => {
    expect(sharedIsFlagged({ wrong: 5, identical: 4 })).toBe(true);
  });
  it("D9 3 identical wrong answers: not flagged", () => {
    expect(sharedIsFlagged({ wrong: 3, identical: 3 })).toBe(false);
  });
  it("D9 4 identical wrong answers out of 8 wrong: not flagged", () => {
    expect(sharedIsFlagged({ wrong: 8, identical: 4 })).toBe(false);
  });
  it("D9 3 right answers each given in under the set seconds: flagged as fast", () => {
    expect(fastCorrect({ a: 2, b: 3, c: 1 }, { a: true, b: true, c: true }, 5)).toBe(3);
  });
  it("D9 2 such answers: not flagged; a wrong answer given quickly: not counted", () => {
    expect(fastCorrect({ a: 2, b: 3, c: 1 }, { a: true, b: true, c: false }, 5)).toBe(2);
  });
});

describe("D10 a question is ready only when nothing on its list of problems is left", () => {
  it("D10 a question with no words: not ready, saying to write it", () => {
    expect(questionProblems(single({ text: "" }))).toContain("Write the question.");
  });
  it("D10 a single-choice question with two answers marked right, or none: not ready", () => {
    const two = single({
      options: [
        { id: "a", text: "A", correct: true, feedback: "" },
        { id: "b", text: "B", correct: true, feedback: "" },
      ],
    } as never);
    const none = single({
      options: [
        { id: "a", text: "A", correct: false, feedback: "" },
        { id: "b", text: "B", correct: false, feedback: "" },
      ],
    } as never);
    expect(questionProblems(two).length).toBeGreaterThan(0);
    expect(questionProblems(none).length).toBeGreaterThan(0);
  });
  it("D10 fewer than two answers, an empty answer, or two answers saying the same thing: not ready", () => {
    expect(
      questionProblems(single({ options: [{ id: "a", text: "A", correct: true, feedback: "" }] } as never))
        .length,
    ).toBeGreaterThan(0);
    expect(
      questionProblems(
        single({
          options: [
            { id: "a", text: "A", correct: true, feedback: "" },
            { id: "b", text: "", correct: false, feedback: "" },
            { id: "c", text: "C", correct: false, feedback: "" },
          ],
        } as never),
      ).length,
    ).toBeGreaterThan(0);
    expect(
      questionProblems(
        single({
          options: [
            { id: "a", text: "Same", correct: true, feedback: "" },
            { id: "b", text: "Same", correct: false, feedback: "" },
          ],
        } as never),
      ).length,
    ).toBeGreaterThan(0);
  });
  it("D10 a picture with no description: not ready", () => {
    expect(
      questionProblems(single({ imageKey: `course/${crypto.randomUUID()}.png`, imageAlt: "" })),
    ).toContain("Describe the image for people who cannot see it.");
  });
  it("D10 a complete question: nothing is listed", () => {
    expect(questionProblems(single())).toEqual([]);
  });
});

describe("D11 a spreadsheet row becomes a question only when every column is right", () => {
  const row = (o: Record<string, string> = {}) => ({
    Question: "Which is safe?",
    "Answer 1": "A harness",
    "Answer 2": "Nothing",
    "Right answer": "1",
    ...o,
  });
  it("D11 a row with every column right: becomes a question", () => {
    expect(rowToQuestion("single", row())).toMatchObject({ ok: true });
  });
  it("D11 a row with no question text: refused, saying so", () => {
    const r = rowToQuestion("single", row({ Question: "" }));
    expect(r.ok).toBe(false);
    expect((r as { problems: string[] }).problems.join(" ")).toMatch(/question/i);
  });
  it("D11 a single-choice row with no right answer named: refused, saying so", () => {
    const r = rowToQuestion("single", row({ "Right answer": "" }));
    expect(r.ok).toBe(false);
    expect((r as { problems: string[] }).problems.length).toBeGreaterThan(0);
  });
  it("D11 several things wrong in one row: each is said", () => {
    const r = rowToQuestion("single", row({ Question: "", Points: "500", Status: "maybe" }));
    expect((r as { problems: string[] }).problems.length).toBeGreaterThanOrEqual(3);
  });
});

describe("D12 follow-up quizzes fall due about a week and a month after finishing, each drawing questions not asked before", () => {
  const finished = new Date("2026-12-01T10:00:00Z");
  const steps = [
    { day: 7, outcomes: [0, 1] },
    { day: 30, outcomes: [0, 1, 2] },
  ];
  const at = (days: number) => new Date(finished.getTime() + days * 86_400_000);
  it("D12 8 days after finishing, the week's quiz unanswered: due", () => {
    expect(followUpSchedule(steps, finished, [], at(8))[0]?.state).toBe("due");
  });
  it("D12 the week's quiz answered: done; the month's, before its day: later", () => {
    const s = followUpSchedule(steps, finished, [7], at(8));
    expect(s.map((x) => x.state)).toEqual(["done", "later"]);
  });
  it("D12 the month's quiz due and the week's never answered: the week's is missed", () => {
    expect(followUpSchedule(steps, finished, [], at(31)).map((x) => x.state)).toEqual(["missed", "due"]);
  });
  it("D12 a quiz draws at least one question on each of its outcomes where there is one", () => {
    const pool = [
      { id: "a", version: 1, outcomes: [0], format: "single" },
      { id: "b", version: 1, outcomes: [0], format: "single" },
      { id: "c", version: 1, outcomes: [1], format: "single" },
      { id: "d", version: 1, outcomes: [2], format: "single" },
    ];
    const picked = drawFollowUp(pool, [0, 1, 2], new Set(), () => 0.5);
    for (const o of [0, 1, 2]) expect(picked.some((q) => q.outcomes.includes(o))).toBe(true);
  });
  it("D12 questions asked in an earlier follow-up come last; formats a follow-up cannot ask are left out", () => {
    const pool = [
      { id: "old", version: 1, outcomes: [0], format: "single" },
      { id: "new1", version: 1, outcomes: [0], format: "single" },
      { id: "new2", version: 1, outcomes: [0], format: "truefalse" },
      { id: "gap", version: 1, outcomes: [0], format: "gap" },
    ];
    const picked = drawFollowUp(pool, [0], new Set(["old"]), () => 0.5);
    expect(picked.map((q) => q.id)).not.toContain("gap");
    expect(picked.at(-1)?.id).toBe("old");
  });
  it("D12 6 days after finishing: the week's quiz is not yet due", () => {
    expect(followUpSchedule(steps, finished, [], at(6))[0]?.state).toBe("later");
  });
});
