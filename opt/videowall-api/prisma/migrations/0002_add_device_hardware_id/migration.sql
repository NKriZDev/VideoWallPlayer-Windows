-- AlterTable
ALTER TABLE "Device" ADD COLUMN "hardwareId" TEXT;

-- CreateIndex
CREATE INDEX "Device_hardwareId_idx" ON "Device" ("hardwareId");

