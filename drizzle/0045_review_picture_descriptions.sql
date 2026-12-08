-- A picture attached to a review comment keeps the short description its attacher gave, as its text alternative (WCAG 1.1.1); stored encrypted, as the attachment's name is.
ALTER TABLE "review_attachments" ADD COLUMN IF NOT EXISTS "description" text;
