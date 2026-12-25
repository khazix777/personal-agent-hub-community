-- All timestamps are Unix seconds. No raw invitation codes, session cookies or client IPs.
CREATE TABLE invitations(hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE users(
 id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, credential TEXT NOT NULL UNIQUE,
 pub TEXT NOT NULL, counter INTEGER NOT NULL, invited_by TEXT NOT NULL UNIQUE
);
CREATE TRIGGER redeem AFTER INSERT ON users BEGIN
 DELETE FROM invitations WHERE hash=NEW.invited_by AND expires>unixepoch();
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'expired') END;
END;
CREATE TABLE challenges(
 hash TEXT PRIMARY KEY, challenge TEXT NOT NULL, name TEXT, invite TEXT, expires INTEGER NOT NULL
);
CREATE INDEX challenge_expiry ON challenges(expires);
CREATE TABLE sessions(hash TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 tag TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX session_expiry ON sessions(expires);
CREATE TABLE attempts(bucket TEXT PRIMARY KEY, n INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX attempt_expiry ON attempts(expires);

-- One CAS per independent game. All three rooms and the wallet share one row.
CREATE TABLE saves(
 uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, app TEXT NOT NULL,
 version INTEGER NOT NULL, state TEXT NOT NULL CHECK(json_valid(state)),
 request TEXT, digest TEXT, result TEXT, PRIMARY KEY(uid,app)
);
CREATE TABLE receipts(
 uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, request TEXT NOT NULL, digest TEXT NOT NULL,
 app TEXT NOT NULL, version INTEGER NOT NULL, result TEXT, PRIMARY KEY(uid,request)
);
CREATE INDEX receipt_age ON receipts(uid,app,version);
CREATE TABLE boards(
 uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, board INTEGER NOT NULL,
 state TEXT NOT NULL, PRIMARY KEY(uid,board)
);
CREATE TRIGGER private_receipt AFTER UPDATE ON saves WHEN NEW.request IS NOT NULL BEGIN
 INSERT INTO receipts VALUES(NEW.uid,NEW.request,NEW.digest,NEW.app,NEW.version,NEW.result);
 DELETE FROM receipts WHERE uid=NEW.uid AND app=NEW.app AND version<=NEW.version-128;
END;
CREATE TRIGGER finished_board AFTER UPDATE ON saves
 WHEN NEW.app='bridge' AND json_extract(NEW.state,'$.game.phase')='done' BEGIN
 INSERT INTO boards VALUES(NEW.uid,json_extract(NEW.state,'$.game.number'),json_extract(NEW.state,'$.game'));
 DELETE FROM boards WHERE uid=NEW.uid AND board<=json_extract(NEW.state,'$.game.number')-100;
END;

CREATE TABLE inference(
 id TEXT PRIMARY KEY, uid TEXT NOT NULL, started INTEGER NOT NULL, active INTEGER NOT NULL
);
CREATE INDEX daily ON inference(started);
CREATE INDEX per_user ON inference(uid,started);
