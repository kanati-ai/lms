# Exam integrity

General functionality for any exam.

Three things help keep an unsupervised exam fair, without supervising anyone: papers that differ from one candidate to the next, a record of what happened during each attempt, and checks of answer patterns afterwards that flag attempts for a person to look at.

## 1. A different paper for each candidate

- Each attempt already draws its questions at random from the exam's plan and shuffles questions and answers. A new attempt by the same person now draws questions they have not seen before first, so a retake is a different paper wherever the bank allows.
- The exam's settings show, for each row of the plan, how many questions it draws, how many ready questions the bank holds and the variety this gives (good when the bank holds at least three times what is drawn, fair at one and a half times, low below that), and how many questions two candidates' papers would share on average.
- Resting over-shown questions (on by default, at 150): a question shown more than the chosen number of times is rested and no longer drawn by this exam. The question's page shows how often it has been shown, and an author can bring it back, which starts the count again.
- Time limits stay as they are: kept by the server.

## 2. A record of each attempt

- Per exam, on by default: the exam page records leaving the page or window (and for how long), leaving full screen, pasting, reloading or reopening the page, and the time spent on each question.
- Per exam: ask candidates to use full screen (on by default), and block pasting into answers (off by default, so pasting is allowed).
- Candidates are told before they start what is recorded, that it helps keep the exam fair and that it never fails anyone on its own. They can start in full screen or without it.
- Administrators (and group managers, for their group's people) see the record on the attempt's page beside its questions and answers: a timeline of what happened and the time on each question. The record never changes a result.

## 3. Answer-pattern checks

- After each attempt is handed in, the checks the exam has switched on run (all on by default):
  - Shared wrong answers: another candidate's attempt at the same exam, on the questions both were given, has the same wrong answers to at least 4 questions making up at least three quarters of this candidate's wrong answers there. Both attempts are flagged, each naming the other.
  - Fast correct answers: at least 3 correct answers given in under the chosen number of seconds each (5 by default). This check and leaving the exam page need the record of each attempt (section 2); with it off they find nothing, and the settings say so.
  - A score jump of more than the chosen number of points (40 by default) since the person's previous attempt.
  - Leaving the exam page more than the chosen number of times (5 by default).
- Flagged attempts appear in Reports, Exam integrity, with the reasons. Reviewing one opens its record and answers; the outcome is either no action or a free retake on a different paper (an extra attempt, shown to the candidate as a free retake), with a note. The result stands unless the candidate chooses to retake. Every review is in the audit log.
- A flag is a reason to look, not a finding: it never changes a result, is never shown to the candidate on the site (a free retake is offered without saying why; their own data download includes it, as it includes everything held about them) and is never included in anything sent to another system.
- The report also lists the questions shown most often, with how often they were answered correctly, so over-exposed or too-easy questions can be replaced.
- Group managers see the report for their group's people: their flagged attempts, and the questions put most often to them, counted from their own attempts only.

## How the Exam integrity report is laid out

Exam integrity is a detail page of the next-gen look (`next-gen-look.md`, "Detail pages"), an administrator's and a group manager's: tiles for the attempts flagged, those to review and the free retakes offered, then the flagged attempts and the questions shown most often as sections of rows.

## Who can and cannot

- Someone who can see reports can open Exam integrity and see the flagged attempts; only someone who can manage people can review a flag, so a reporter cannot record an outcome and a learner cannot open the report at all. Tests: AB8.
- A group manager can see the flagged attempts and the questions shown most often for their own group's people; they cannot see anyone else's attempts in those lists. Tests: CR15, Z9.
- A candidate's exam page can record what happens during their own attempt; it cannot record events against anyone else's attempt. Tests: AB4.
- A review can give a free retake with a note; a flag or a review cannot change a result, which stays as it was. Tests: AB7.
