-- Preserve existing identifiers, credentials, sessions, saves and foreign keys.
-- Old registrations remain ordinary even when a name resembles the owner.
DROP TRIGGER redeem;
DELETE FROM invitations;
DELETE FROM challenges;
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin'));
ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN (0,1));
ALTER TABLE users ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN registered INTEGER;
ALTER TABLE users ADD COLUMN name_key TEXT;
CREATE UNIQUE INDEX new_names ON users(name_key) WHERE name_key IS NOT NULL;
CREATE INDEX existing_names ON users(name COLLATE NOCASE);
CREATE UNIQUE INDEX sole_owner ON users(role) WHERE role='admin';
CREATE INDEX recent_signups ON users(registered);
CREATE INDEX session_owner ON sessions(uid);
CREATE TABLE registration(
 id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL CHECK(paused IN (0,1)),
 revision INTEGER NOT NULL, claim_hash TEXT, expires INTEGER, sitekey TEXT
);
INSERT INTO registration(id,paused,revision) VALUES(1,0,0);
CREATE TRIGGER consume_claim AFTER INSERT ON users WHEN NEW.role='admin' BEGIN
 UPDATE registration SET claim_hash=NULL,expires=NULL WHERE id=1;
END;
CREATE TRIGGER revoke_sessions AFTER UPDATE OF disabled ON users WHEN NEW.disabled=1 BEGIN
 DELETE FROM sessions WHERE uid=NEW.id;
END;
