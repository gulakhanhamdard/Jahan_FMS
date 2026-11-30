-- A device identifier must belong to exactly one account. Existing duplicate
-- registrations are ambiguous, so keep the earliest one and drop the rest.
DELETE FROM "OfflineDevice" a
USING "OfflineDevice" b
WHERE a."deviceId" = b."deviceId"
  AND (a."registeredAt", a."userId") > (b."registeredAt", b."userId");

CREATE UNIQUE INDEX "OfflineDevice_deviceId_key" ON "OfflineDevice"("deviceId");
