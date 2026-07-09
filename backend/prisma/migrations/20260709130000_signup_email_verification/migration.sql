-- AlterEnum
ALTER TYPE "AuthOtpPurpose" ADD VALUE 'SIGN_UP';

-- AlterTable
ALTER TABLE "User" ADD COLUMN "emailVerified" BOOLEAN NOT NULL DEFAULT true;
