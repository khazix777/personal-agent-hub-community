-- Existing users, challenges and one-use invitations keep their original identifiers.
CREATE TABLE shared_invitations(
 hash TEXT PRIMARY KEY NOT NULL CHECK(length(hash)=43),
 expires INTEGER NOT NULL,
 remaining INTEGER NOT NULL DEFAULT 20 CHECK(typeof(remaining)='integer' AND remaining BETWEEN 0 AND 20),
 revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1))
);
-- Keep the UNIQUE users.invited_by constraint. Each shared redemption has its own
-- digest:slot identifier. AFTER INSERT runs only for a successfully inserted user.
DROP TRIGGER redeem;
CREATE TRIGGER redeem AFTER INSERT ON users WHEN length(NEW.invited_by)=43 BEGIN
 DELETE FROM invitations WHERE hash=NEW.invited_by AND expires>unixepoch();
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'expired') END;
END;
CREATE TRIGGER redeem_shared AFTER INSERT ON users WHEN length(NEW.invited_by)<>43 BEGIN
 UPDATE shared_invitations SET remaining=remaining-1
 WHERE hash=substr(NEW.invited_by,1,43) AND NEW.invited_by=hash||':'||remaining
 AND revoked=0 AND remaining>0 AND expires>unixepoch();
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'unavailable') END;
END;
