-- The Self-host license moves from Polar to Tiun: the Tiun account that bought it.
ALTER TABLE "User" ADD COLUMN "tiunUserId" TEXT;
CREATE UNIQUE INDEX "User_tiunUserId_key" ON "User"("tiunUserId");
