ALTER TABLE "review_comments" ADD COLUMN "number" integer;--> statement-breakpoint
-- Comments already made keep the numbers they were shown with: their order on the course, replies left out.
UPDATE "review_comments" AS c SET "number" = n.number
FROM (
	SELECT "id", row_number() OVER (PARTITION BY "course_id" ORDER BY "created_at", "id") AS number
	FROM "review_comments" WHERE "parent_id" IS NULL
) AS n
WHERE c."id" = n."id";--> statement-breakpoint
CREATE UNIQUE INDEX "review_comments_number_unique" ON "review_comments" USING btree ("course_id","number");
