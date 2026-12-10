-- AlterTable
ALTER TABLE "Consultant" ADD COLUMN "whatsappEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Consultant" ADD COLUMN "whatsappCountryCode" TEXT NOT NULL DEFAULT '972';
