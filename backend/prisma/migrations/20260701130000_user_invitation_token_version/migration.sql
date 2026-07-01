-- Invalidate previously issued invitation links when roles are removed or re-sent
ALTER TABLE "User" ADD COLUMN "invitationTokenVersion" INTEGER NOT NULL DEFAULT 0;
