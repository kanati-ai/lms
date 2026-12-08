ALTER TABLE "courses" ADD COLUMN "last_comment_number" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Each course starts from the highest number its comments have now; from here on the number only goes up.
UPDATE "courses" AS c SET "last_comment_number" = m.top
FROM (SELECT "course_id", max("number") AS top FROM "review_comments" GROUP BY "course_id") AS m
WHERE c."id" = m."course_id" AND m.top IS NOT NULL;
