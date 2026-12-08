-- Marks an account switched off by the Super Admin (Organisation -> Users), as opposed to one that
-- is inactive only because its last staff membership ended. A temple cannot switch the first kind
-- back on by re-adding or reactivating the person as staff.
ALTER TABLE "users" ADD COLUMN "orgDeactivatedAt" TIMESTAMP(3);
