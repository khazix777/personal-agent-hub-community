-- Messages have opaque external IDs. The local sequence orders concurrent inserts
-- and gives each membership a history floor, independent of wall-clock precision.
CREATE TABLE chat_messages(
 seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, channel TEXT NOT NULL,
 author TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 400), sent INTEGER NOT NULL
);
CREATE INDEX chat_history ON chat_messages(channel,seq,author,sent,id);
CREATE INDEX chat_frequency ON chat_messages(author,sent);
CREATE INDEX chat_expiry ON chat_messages(sent);
CREATE TABLE chat_groups(
 channel TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 24)
);
CREATE TABLE chat_roster(
 uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, channel TEXT NOT NULL,
 floor INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(uid,channel)
);
CREATE INDEX chat_members ON chat_roster(channel,uid);
CREATE TABLE chat_invites(
 ticket TEXT PRIMARY KEY, channel TEXT NOT NULL REFERENCES chat_groups(channel) ON DELETE CASCADE,
 target TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, stamp TEXT NOT NULL, expires INTEGER NOT NULL,
 UNIQUE(channel,target)
);
CREATE INDEX chat_invite_target ON chat_invites(target,expires);
CREATE INDEX chat_invite_link ON chat_invites(stamp);
CREATE TABLE chat_reports(
 message TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
 reporter TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, reported INTEGER NOT NULL,
 PRIMARY KEY(message,reporter)
);
CREATE INDEX chat_block_left ON social_links(a,stamp) WHERE block_a=1 OR block_b=1;
CREATE INDEX chat_block_right ON social_links(b,stamp) WHERE block_a=1 OR block_b=1;
-- One counter per sender, overwritten on the next UTC day. No message copies.
CREATE TABLE chat_sender_day(
 author TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 day INTEGER NOT NULL,total INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE chat_days(day INTEGER PRIMARY KEY, total INTEGER NOT NULL);

-- Only new tables are backfilled. The original links and seats remain authoritative.
INSERT INTO chat_roster(uid,channel)
 SELECT a,'d.'||stamp FROM social_links WHERE state='friend'
 UNION ALL SELECT b,'d.'||stamp FROM social_links WHERE state='friend'
 UNION ALL SELECT uid,'t.'||room FROM table_members;
CREATE TRIGGER chat_link AFTER UPDATE OF stamp ON social_links BEGIN
 DELETE FROM chat_invites WHERE stamp=OLD.stamp;
 DELETE FROM chat_roster WHERE channel='d.'||OLD.stamp;
 INSERT INTO chat_roster(uid,channel) SELECT NEW.a,'d.'||NEW.stamp WHERE NEW.state='friend';
 INSERT INTO chat_roster(uid,channel) SELECT NEW.b,'d.'||NEW.stamp WHERE NEW.state='friend';
END;
CREATE TRIGGER chat_unlink AFTER DELETE ON social_links BEGIN
 DELETE FROM chat_invites WHERE stamp=OLD.stamp;
 DELETE FROM chat_roster WHERE channel='d.'||OLD.stamp;
END;
-- table_layout rebuilds table_members on any seat change. Preserve continuing
-- players' cursors, drop only departures and fence off all prior messages on reentry.
CREATE TRIGGER chat_seated AFTER INSERT ON table_members BEGIN
 INSERT OR IGNORE INTO chat_roster(uid,channel,floor)
 VALUES(NEW.uid,'t.'||NEW.room,coalesce((SELECT max(seq) FROM chat_messages),0));
END;
CREATE TRIGGER chat_departed AFTER UPDATE OF seats ON friend_tables WHEN OLD.seats<>NEW.seats BEGIN
 DELETE FROM chat_roster WHERE channel='t.'||NEW.id AND uid NOT IN
 (SELECT json_extract(value,'$.uid') FROM json_each(NEW.seats) WHERE json_extract(value,'$.uid') IS NOT NULL);
END;
CREATE TRIGGER chat_closed AFTER DELETE ON friend_tables BEGIN
 DELETE FROM chat_roster WHERE channel='t.'||OLD.id;
END;
CREATE TRIGGER chat_group_created AFTER INSERT ON chat_groups BEGIN
 INSERT INTO chat_roster(uid,channel) VALUES(NEW.owner,NEW.channel);
END;
CREATE TRIGGER chat_group_closed AFTER DELETE ON chat_groups BEGIN
 DELETE FROM chat_roster WHERE channel=OLD.channel;
END;
CREATE TRIGGER chat_joined AFTER INSERT ON chat_roster WHEN substr(NEW.channel,1,2)='g.' BEGIN
 DELETE FROM chat_invites WHERE channel=NEW.channel AND target=NEW.uid;
END;
CREATE TRIGGER chat_usage AFTER INSERT ON chat_messages BEGIN
 DELETE FROM social_ops WHERE rowid IN
  (SELECT rowid FROM social_ops WHERE expires<unixepoch() LIMIT 8);
 DELETE FROM chat_messages WHERE seq IN
  (SELECT seq FROM chat_messages WHERE sent<=unixepoch()-604800 ORDER BY sent LIMIT 8);
 INSERT INTO chat_sender_day VALUES(NEW.author,NEW.sent/86400,1)
 ON CONFLICT(author) DO UPDATE SET day=excluded.day,
 total=CASE WHEN day=excluded.day THEN total+1 ELSE 1 END;
 DELETE FROM chat_days WHERE day<NEW.sent/86400-1;
 INSERT INTO chat_days VALUES(NEW.sent/86400,1) ON CONFLICT(day) DO UPDATE SET total=total+1;
END;
CREATE VIEW chat_access AS
 SELECT r.uid,r.channel,r.floor,r.seen,peer.name AS title,0 AS admin FROM chat_roster r
 JOIN social_links l ON l.stamp=substr(r.channel,3) AND l.state='friend' AND r.uid IN(l.a,l.b)
 JOIN users peer ON peer.id=CASE WHEN l.a=r.uid THEN l.b ELSE l.a END
 WHERE substr(r.channel,1,2)='d.' AND l.block_a=0 AND l.block_b=0
 UNION ALL
 SELECT r.uid,r.channel,r.floor,r.seen,g.title,g.owner=r.uid FROM chat_roster r
 JOIN chat_groups g ON g.channel=r.channel WHERE substr(r.channel,1,2)='g.'
 UNION ALL
 SELECT r.uid,r.channel,r.floor,r.seen,'好友牌桌',0 FROM chat_roster r
 JOIN table_members m ON m.uid=r.uid AND m.room=substr(r.channel,3)
 JOIN friend_tables t ON t.id=m.room AND t.expires>unixepoch() WHERE substr(r.channel,1,2)='t.';
