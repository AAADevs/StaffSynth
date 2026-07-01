-- Allow users to have no assigned system role after role removal
ALTER TABLE "User" ALTER COLUMN "role" DROP NOT NULL;
