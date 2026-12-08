# The learner's plan and follow-up questions

A learner's journey through a course, shaped by the course's size (`docs/features/course-builder.md`, "Course size"). 

The aim is that a learner always knows what the course gives them, what is next, how long it takes and when they will finish, and that what they learn is still there months later. Nothing in it uses points, countdowns or "we miss you" messages: progress is shown as lessons done, the days in a row the learner has learnt something (on Home once there are two or more, and after each lesson) and the date they will finish, and reminders are about the learner's real need, their next lesson and their certificate.

## 1. Starting a course

A course not yet begun opens on its starting screens (`/learn/<course>/start`) instead of its first page. "Not yet begun" means the learner has no plan, nothing done and no place saved; someone part way through, or who has finished, goes straight in, and so does a link to a page of the course. Administrators viewing as a learner and visitors on the demonstration site never see them. Help settings has a switch, **A plan when starting a course**, on by default.

Every step is a plain form, so it works without the page's scripts. Each has a close button at the top left (back to the course's page), a progress bar, the outcome counted as its first step, and its one main button at the foot of the screen, within a thumb's reach on a phone.

1. **The outcome first.** The course's name, what it is for (the Brief's "What this course is for", or its summary), its length ("About 2 hours 30 minutes": the course's one time, written as every screen writes it, `docs/features/course-view.md`, section 14), its certificate and how long it lasts (whole years as years, "Certificate valid for 3 years", as the course home says it; EW13), and **You will be able to** with its outcomes (five at most). "Your progress is saved as you go, so you can pick up on any device."
2. **Up to three quick questions**, each with an answer already chosen, so the default is one press:
   - **Which describes you best?** The roles the course offers (`details.audienceOptions`, up to six, each with a line under it); the first is chosen. Asked only when the course has roles. The role goes on the plan.
   - **How much do you know already?** It's new to me; I know some of it (chosen); I do this every day. Asked only when the course has a module the needs check can ask about (below). Choosing either of the last two opens the needs check.
   - **When suits you for 10 minutes of learning?** Before work (7am, chosen), At lunch (12 noon) or In the evening (7pm), with **Your reminder will say** showing the reminder's words for this learner. **Turn on reminders**, or **Not now** for none. The site sends emails on the hour, so the times are on the hour.
3. **Your plan is ready.** "Certificate by Monday 21 December" (or "Finished by" for a course without one; "Certificate once your evidence is accepted" while staff must accept evidence, and "No finish date yet" while a required session has no day for the learner, below), the pace, the lessons left, the reminder time and the role; the modules in order with their lessons and minutes ("1 lesson · about 1 minute"; a module's minutes include its practice check, so the modules add up to the course's time), a module the needs check showed they know ticked and "Skipped: you know this", the exam with its lesson and minutes like any module, marked as exam, so the rows add up to the lessons and the time (EW11); and **Start lesson 3** (the first lesson still to do), which saves the plan and opens that lesson.

**Skip the questions and start**, under Get started, saves a plan with the answers as they are and opens the first lesson.

### By size

- **Quick (S)**: the outcome screen only, then **Start** opens the first lesson. No questions and no reminders: a quick course is done in one go.
- **Standard (M)**: as above, at 10 minutes a day.
- **In depth (L)**: as above, at 30 minutes a day, and the plan also lists **Day by day**: each working day, its lessons and minutes ("2 lessons · about 32 minutes: …", the practice check that follows them included), and a live session on its own day ("Live session at 14:00: Ladder practical, 1 hour 30 minutes"). A title the course uses more than once is named with its module: "Check your understanding (Module 2)".

### The needs check

The needs check finds what the learner does not know yet, so their pathway keeps those modules and skips the ones they know. It asks up to two questions on each module that ends in practice questions (a knowledge check) and holds nothing but pages, videos and documents besides; the questions come from that module's own knowledge checks, in the quick formats (single choice, multiple response, true or false), without their answers in the page. A module is known when every question asked about it was answered right. The modules it shows they know are kept with the plan being made on the server, never sent back by the page. When the plan is saved, the pages, videos and documents in those modules are counted as done, marked in the learner's record as done by the needs check (`item_progress.via`); exams and course packages never are. "They don't count towards anything": the course's exam still covers every outcome.

### The plan's dates

Lessons are the items that count towards finishing (`isLesson`). Every page still to go through falls on a working day (Monday to Friday) at the course's pace: a day takes lessons until the next would pass its minutes, and always at least one, and a practice check goes with the lesson before it. A page's minutes are the same as on every other screen (`itemTimes`; `docs/features/course-view.md`, sections 9 and 14). A practice check behind the learner's place is not planned again, and optional items are not planned at all, as they are not in the course's time. The plan starts today, or the next working day.

Since decision 0081 a required live session still to attend sits on its own date: the session the learner has booked, or else the session if it has not started and still has places (`sessionDays`, which gives each session its day and time, or why it has none). Its own length counts on its day, not in that day's lesson minutes, and lessons after it in the course may be planned before it, unless they open only once it is attended (a module that opens once the one holding it is complete, or a course taken in order): those are planned on its day or later (`opensAfter`, EY9). The finish date is the later of the last lesson's day and the last required session's, so it is never before either.

No date is promised that the learner cannot keep (`finishWords` says it the same way on the plan, Home, the end of a module and the reminder):

- A required session that is full, has started without a place for the learner, or has no date gives no finish date: "No finish date yet", what is wrong ("Ladder practical is full") and what to do, with Open Ladder practical and Ask for help on the plan. Each is a button that saves the plan first, reminders and all, then opens the session, or Help's question form naming the session and its course with the question begun ("I would like a place on Ladder practical (Ladder Safety), or another date."; tests ET11 and ET20). A session in a module not open yet still says when it is, its places, and when full the full session's words with Ask for help, but cannot be booked (ET12).
- While evidence needs staff to accept it, or attendance at a session already held is still to be marked, the plan dates the learner's own part and says "Certificate once your evidence is accepted" (or "once your attendance is marked").

The date the plan was made with is kept with it, and the course, Home and the lesson reminder show the date at the learner's pace now (`planNow`), so a plan made before a session was booked moves with it.

The date is worked out in that one place, from the same inputs on every screen: what is done with when, the sessions and the moment it is asked, the time of day included (tests ET1 to ET5). It moves only when the learner's progress or the sessions change. The page open never moves it: a practice check is planned with the lesson before it while that lesson is still to do. The lessons done today fill today's minutes first, so doing today's lessons leaves the date where it was; the walk was told Friday 4 December, then 3 December five minutes later, as today was counted again. A booked session that has started, by the time of day, is held: the plan waits for attendance rather than promise that day. A learner marked as not attending a required session has no finish date: "no finish date yet: Refresher practical was marked as not attended", with "Ask for help to be offered another date."

## 2. Home

Home opens on the course to carry on with (`docs/features/learner-design.md`, section 9), headed **Start here** until the learner has opened it and **Carry on** after, with **Start** or **Continue** to match: opening a lesson makes a course started, even with nothing yet done. Its card now says **Next: <lesson> · 4 min**, what is next by the one rule every screen uses (`nextPage`; `docs/features/course-view.md`, section 14), so **Continue** opens the page it names, and, once the learner has a plan, opened or not, "3 of 7 lessons done · finish by 9 December" (or the plan's other words: "· no finish date yet: Ladder practical is full", "· your part done by 9 December · certificate once your evidence is accepted"). When nothing is left for the learner but what waits on staff, the card names no next lesson and says what it waits on instead: "Nothing to do until your attendance at Ladder practical is marked.", "Nothing to do until your evidence for … is marked.", or after Did not attend "Ladder practical was marked as not attended. Ask for help to be offered another date.", with **Ask for help** under Continue, as the end of the module gives it (EW3, EW4, EY1, EY2). A booked session still to come is named by when to go: "Go to Ladder practical on Tuesday 8 December at 10:00 (UK time)." (EY3). On a phone its **Continue** is one large button the width of the card. It is not pinned to the foot of the screen: pinned above the tab bar, it covered the links the page scrolled under it.

- **Actions** lists follow-up questions that are due ("Follow-up questions, a week on", 3 min), which open them, and any course whose finishing staff took back in the last 30 days, in plain words ("Ladder practical was marked as not attended, so Ladder Safety is not finished yet and its certificate has been withdrawn."), until it is finished again.
- **Coming up** lists refreshers (a certificate that runs out within four months, "we'll remind you nearer the time") and the next follow-up of each course finished in the last seven months, with its date.

## 3. Lessons

The course view (`docs/features/course-view.md`) keeps its progress marks at the top and its Back and Next at the foot. Quick questions inside a page say "Right." or "Not quite." with the reason, and never praise the person. At the end of a module the Next card names the module of what is next and the main button, **Next lesson · 4 min** (or Continue to the exam), opens it; the quieter one is **Done for today**, back to Home. With a plan it adds "At this pace you finish by 9 December." (or the plan's other words, `finishWords`).

## 4. Finishing

The finishing screen (`docs/features/course-view.md`, section 8) adds the certificate to the learner's Record with its renewal date and reminder, offers the next course, and under **Follow-up questions** lists the ones to come: "a week on (8 December), a month on (31 December)…", with **Answer them now** when one is due.

## 5. Follow-up questions

After a course, short follow-up quizzes make it stick (playbook F1 to F5):

- **When.** About a week and a month after finishing (`followUpDays` of the course's size), on every outcome. For a course with outcomes marked as fading quickly, also about 3 and 6 months after (`fadingFollowUpDays`), on those outcomes only. Each is due from its day until the next one is due; one not answered by then is missed and not offered again.
- **What.** 3 to 5 questions, one on each of its outcomes first, drawn from the course's own question banks (its knowledge checks and its exams), in the quick formats. A question's outcome is the one its own Outcome names, or else those of the check or exam it is drawn for. Questions not asked in an earlier follow-up come first, so the next one asks about a different situation; an outcome with only one question asks it again. A course with no question a follow-up can ask (pages only, say) has no follow-ups at all: none on Home, on the finishing screen or by email (test EF14).
- **How.** `/learn/<course>/follow-up`: "3 quick questions · to keep it fresh. Under 3 minutes; your answers don't change your certificate." One form, so it works without scripts. Each answer then says Right or Not this time, the right answer and why. Answered once; opening it again shows the feedback.
- **Results** are kept by outcome, stored encrypted, for the course's designer: how many answers on each outcome were right at each follow-up, and from how many people (`followUpResults`). The builder will show them; the learner's own are in their data download.

### Fade risk

The designer marks each outcome as fading quickly (high), medium or slowly (low): `details.outcomeFade` in the course model, in the order of the outcomes, each one of `high`, `medium` and `low`; left out, an outcome is medium. High is for what people rarely use and must get exactly right, such as emergency and rescue steps or inspection criteria; low for what they use every day. Compare and Change history name it. `withOutcomeFade` keeps each mark with its outcome when one is added, moved or removed. The builder's control for it comes with the builder's own work; until then it can be set through the course model.

## 6. Reminders

Two automatic emails (`docs/features/notifications-and-email-log.md`), each with its switch and wording in Notifications, and each one a learner can turn off in Notification preferences:

- **Lesson reminder** (`lessonReminder`): only to learners who chose a time in their plan; on working days, from that hour, once a day, until they finish, and not on a day they have already done a lesson or spent time on the course. "Next in Data Protection: Lesson 3 of 7: Sharing personal data. It takes about 4 minutes, and keeps you on track to finish by 9 December." It names what is next as Home does; a practice check is named as practice ("Check your understanding (practice)").
- **Follow-up quiz** (`followUp`): on the day a follow-up falls due, once. "It is a week since you finished Data Protection. 3 quick questions, under 3 minutes, show what has stuck. Your answers don't change your certificate."

## What is stored

- `enrolments.plan`: the role, how much they knew, the reminder time, the modules the needs check showed they know, when it was made and its finish date. Null until they make one.
- `item_progress.via`: "needs-check" for a lesson counted as done because the needs check showed they knew its module.
- `follow_ups`: one row for each follow-up a learner is given: the day, the questions drawn with their outcomes, and once answered the answers and results by outcome (encrypted).

## Who can and cannot

- A learner on a course can make their own plan, take its needs check and answer their own follow-ups; they cannot make or change anyone else's, and the modules the needs check counts as known come only from the server's marking, never from what the page sends. Tests: EF4, EF7.
- A learner can see a needs check's or follow-up's questions; their page cannot hold the right answers or the reasons until the server has marked them. Tests: EF4, EF6.
- A course's designer can see follow-up results by outcome as totals with a count of people; they cannot see whose answers they were. Tests: EF6.
- An administrator can switch the plan off for the site and change or switch off both emails; a learner can turn either email off for themselves but cannot change anyone else's. Tests: EF5, AF8.
