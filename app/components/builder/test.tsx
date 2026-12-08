import { useState } from "react";
import { HelpHint } from "~/components/help-hint";
import { type Item, type ItemKind, kindLabel, moduleName, newItem } from "~/config/course-model";
import { courseBanks, isTestItem, readyQuestions, sharedQuestions, testBank } from "~/config/course-stages";
import { FORMATS, type Format } from "~/config/questions";
import { findItem, SidePanel, useBuilder } from "./context";
import { itemLine } from "./describe";
import { Field, Inspector } from "./frame";
import { type BIconName, KindTile } from "./icons";
import { ItemSettings } from "./outline";
import { QuestionWriter } from "./question-writer";
import { StageWork } from "./stage-work";
import { OutcomeMarks, OutcomeVariants } from "./test-outcomes";
import { type BankChoice, CheckPanel, ExamPanel } from "./test-panels";
import type { ToolGroup } from "./toolbar";

/**
 * Test (docs/features/course-builder.md, "Test"): the course's knowledge checks and its exam, with the questions
 * each one uses. Questions live in question banks; they are written and changed here, in place, and kept in the
 * bank behind the test (decision 0078), whose own page shows them all.
 */

type Q = BankChoice["questions"][number] & { bankId: string; bank: string };

export function TestStage() {
  const b = useBuilder();
  const { doc, update, editable, setNotice } = b;
  // A new question of the kind chosen in the toolbar, opened in place under the test's questions.
  const [startWith, setStartWith] = useState<{ format: Format; n: number } | null>(null);
  const banks = b.data.banks as BankChoice[];
  const all = doc.modules.flatMap((m) => m.items);
  const tests = all.filter(isTestItem);
  const at = findItem(doc, b.itemId);
  const item = at && isTestItem(at.item) ? at.item : (tests[0] ?? null);
  const part = (it: Item) => doc.modules.findIndex((m) => m.items.some((x) => x.id === it.id)) + 1;
  // A check and an exam that can use the same questions (security review M4): the check would show the answers.
  const shared = item ? (sharedQuestions(doc, banks)[item.id] ?? []) : [];
  const names = (list: string[]) => list.map((t) => `"${t}"`).join(" and ");
  const setItem = (change: (x: Item) => void, key = "") =>
    update((d) => {
      const found = findItem(d, item?.id ?? null);
      if (found) change(found.item);
      return d;
    }, key);
  const add = (kind: ItemKind) => {
    const it = newItem(kind, kind === "exam" ? "Exam" : "Check your understanding");
    update((d) => {
      d.modules.at(-1)?.items.push(it);
      return d;
    });
    b.go({ item: it.id });
    setNotice(`${kindLabel(kind)} added to the last module. Move it from its menu on the module card.`);
  };

  // The banks this course's own tests draw on, and the questions the selected item uses.
  const used = courseBanks(doc, banks);
  const everything: Q[] = banks.flatMap((bk) =>
    bk.questions.map((q) => ({ ...q, bankId: bk.id, bank: bk.title })),
  );
  let questions: Q[] = [];
  if (item?.kind === "check")
    questions =
      item.mode === "chosen"
        ? item.questionIds.map((id) => everything.find((q) => q.id === id)).filter((q): q is Q => Boolean(q))
        : everything.filter((q) => q.bankId === item.bankId && (!item.topic || q.topic === item.topic));
  if (item?.kind === "exam")
    questions = everything.filter((q) =>
      item.plan.some((row) => row.bankId === q.bankId && (!row.topic || row.topic === q.topic)),
    );
  const ready = questions.filter((q) => q.status === "ready").length;
  const drawn = item?.kind === "exam" ? item.plan.reduce((n, row) => n + row.count, 0) : 0;
  // Where a question written here is kept: this test's own bank, or one the course already uses. Never the
  // site's first bank, which belongs to another course (FA1): with none, the course is offered one of its own.
  const addTo = (item ? testBank(item, banks) : "") || used[0] || "";

  // The toolbar: a new question of each kind, written in the bank this test draws on, and the bank itself.
  const formatIcon: Record<string, BIconName> = {
    single: "check",
    multiple: "list",
    truefalse: "done",
    gap: "text",
    matching: "link",
    order: "steps",
  };
  const newQuestion = (f: (typeof FORMATS)[number]) => ({
    key: f.format,
    label: f.label,
    icon: formatIcon[f.format],
    disabled: !editable || !addTo,
    onClick: () => {
      setStartWith((s) => ({ format: f.format, n: (s?.n ?? 0) + 1 }));
      window.setTimeout(
        () =>
          document
            .querySelector<HTMLElement>("[data-question-form] textarea, [data-question-form] input")
            ?.focus(),
        60,
      );
    },
  });
  const tools: ToolGroup[] = item
    ? [
        {
          key: "question",
          label: "Add question",
          hint: addTo ? undefined : "Create or choose a question bank first",
          tools: FORMATS.slice(0, 3).map(newQuestion),
          more: FORMATS.slice(3).map(newQuestion),
          moreLabel: "More kinds",
        },
        {
          key: "bank",
          label: "Question banks",
          bare: true,
          tools: [
            {
              key: "bank",
              label: "Open in the question bank",
              icon: "book",
              to: addTo ? `/admin/courses/banks/${addTo}` : "/admin/courses/banks",
            },
          ],
          more: [{ key: "all", label: "All question banks", icon: "book", to: "/admin/courses/banks" }],
          moreLabel: "Other banks",
        },
      ]
    : [];

  return (
    <StageWork
      tools={tools}
      panel={
        <SidePanel
          offer={{ place: "test", item }}
          context={item ? `For “${item.title}”.` : undefined}
          manual={
            item ? (
              <Inspector title={kindLabel(item.kind)} sub={item.title || "Untitled"}>
                <div className="b-pb">
                  <ItemSettings item={item} />
                </div>
                {item.kind === "exam" && (
                  <div className="b-pb" data-bank-cover="">
                    <h3 className="b-pt">Question selection</h3>
                    {item.plan.filter((r) => r.bankId).length === 0 ? (
                      <p className="b-note">Add a plan row to select the exam's questions.</p>
                    ) : (
                      item.plan
                        .filter((r) => r.bankId)
                        .map((row) => {
                          const have = readyQuestions(banks, row.bankId, row.topic);
                          const low = have < row.count;
                          return (
                            <div key={row.id} className="b-cov">
                              <div>
                                <b>{row.topic || "Any topic"}</b>
                                <span>
                                  {low
                                    ? `${have} available, ${row.count} needed`
                                    : `${row.count} selected from ${have}`}
                                </span>
                              </div>
                              <div className={`b-bar${low ? " low" : ""}`} aria-hidden="true">
                                <i
                                  style={{
                                    width: `${Math.min(100, Math.max(6, (have / Math.max(row.count, 1)) * 50))}%`,
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })
                    )}
                    <p className="b-hint" style={{ marginTop: 10 }}>
                      Only questions marked Ready are used. Each attempt gets a new random selection.
                    </p>
                  </div>
                )}
              </Inspector>
            ) : (
              <Inspector title="Test" sub="Nothing selected">
                <div className="b-pb">
                  <p className="b-note" data-nothing-selected="">
                    A knowledge check is practice only. An exam counts towards course completion.
                  </p>
                </div>
              </Inspector>
            )
          }
        />
      }
    >
      {!item ? (
        <section className="b-grp b-sec">
          <h2 className="b-h">No test yet</h2>
          <p className="b-p">
            Tests are optional. Add a knowledge check for practice, or an exam that counts towards course
            completion.
          </p>
          {editable && (
            <div className="b-kinds b-kinds-plain">
              <button type="button" className="b-kind" onClick={() => add("check")}>
                <KindTile kind="check" round size={15} />
                Add a knowledge check
              </button>
              <button type="button" className="b-kind" onClick={() => add("exam")}>
                <KindTile kind="exam" round size={15} />
                Add an exam
              </button>
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="b-grp b-sec" aria-labelledby="test-h" data-test-item={item.id}>
            <div className="b-testh">
              <KindTile kind={item.kind} />
              <div className="b-t">
                <div className="flex items-center gap-1">
                  <h2 className="b-h" id="test-h">
                    {item.title || kindLabel(item.kind)}
                  </h2>
                  <HelpHint id="builder.test" />
                </div>
                <p className="b-p">
                  Module {part(item)} · {itemLine(item)}
                </p>
              </div>
            </div>
            {item.kind === "exam" && (
              <dl className="b-facts">
                <div className="b-fact">
                  <dt>Questions</dt>
                  <dd>
                    {drawn} of {ready}
                  </dd>
                </div>
                <div className="b-fact">
                  <dt>Pass mark</dt>
                  <dd>{item.passMark}%</dd>
                </div>
                <div className="b-fact">
                  <dt>Attempts</dt>
                  <dd>{item.attempts ?? "No limit"}</dd>
                </div>
                <div className="b-fact">
                  <dt>Time limit</dt>
                  <dd>{item.timeLimitMinutes ? `${item.timeLimitMinutes} min` : "None"}</dd>
                </div>
              </dl>
            )}
            {shared.length > 0 && (
              <p className="k-note k-note-warn" role="note" data-shared-questions="">
                {item.kind === "check"
                  ? `This check shares questions with the exam ${names(shared)}. A knowledge check reveals correct answers, so learners could see exam answers in advance. Use a different bank or topic for the check.`
                  : `The knowledge check ${names(shared)} shares questions with this exam. A knowledge check reveals correct answers, so learners could see exam answers in advance. Use a different bank or topic for the check.`}
              </p>
            )}
            <Field id="i-title" label="Title">
              <input
                id="i-title"
                className="k-field"
                value={item.title}
                disabled={!editable}
                maxLength={200}
                onChange={(e) => setItem((x) => (x.title = e.target.value), `i-title-${item.id}`)}
              />
            </Field>
            <div className="b-legacy">
              {item.kind === "check" && (
                <CheckPanel
                  item={item}
                  editable={editable}
                  setItem={setItem}
                  banks={banks}
                  courseBank={addTo}
                />
              )}
              {item.kind === "exam" && (
                <ExamPanel
                  item={item}
                  editable={editable}
                  setItem={setItem}
                  banks={banks}
                  courseBank={addTo}
                  adjustments={b.data.adjustments.filter((a) => a.itemId === item.id)}
                  canManage={b.data.canManage}
                  modules={doc.modules
                    .map((m, mi) => ({ m, title: moduleName(mi + 1, m.title) }))
                    .filter(({ m }) => !m.items.some((x) => x.id === item.id))
                    .map(({ m, title }) => ({ id: m.id, title }))}
                />
              )}
            </div>
          </section>
          {item.kind === "exam" && <OutcomeMarks item={item} setItem={setItem} />}
          <OutcomeVariants item={item} questions={questions} />
          <QuestionWriter
            item={item}
            questions={questions}
            addTo={addTo}
            setItem={setItem}
            startWith={startWith}
          />
        </>
      )}
    </StageWork>
  );
}
