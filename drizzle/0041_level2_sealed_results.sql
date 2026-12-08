-- not additive: scores, marks and passes become text, to hold them encrypted (decision 0059); earlier versions cannot read them.
-- Changing a column to text again changes nothing, so every statement can run again without harm.
ALTER TABLE "exam_attempts" ALTER COLUMN "score" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "exam_attempts" ALTER COLUMN "max_score" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "exam_attempts" ALTER COLUMN "percent" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "exam_attempts" ALTER COLUMN "passed" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "question_responses" ALTER COLUMN "correct" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "question_responses" ALTER COLUMN "score" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "scorm_attempts" ALTER COLUMN "score_percent" SET DATA TYPE text;