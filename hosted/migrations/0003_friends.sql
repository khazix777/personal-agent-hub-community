-- Entirely additive. No access to existing single-player saves or balances.
CREATE TABLE social_links(
 a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 state TEXT NOT NULL CHECK(state IN ('none','pending','friend')),
 owner TEXT NOT NULL, stamp TEXT NOT NULL UNIQUE,
 block_a INTEGER NOT NULL DEFAULT 0, block_b INTEGER NOT NULL DEFAULT 0,
 expires INTEGER NOT NULL, cooldown INTEGER NOT NULL,
 writer TEXT NOT NULL, request TEXT NOT NULL, signature TEXT NOT NULL,
 PRIMARY KEY(a,b), CHECK(a<b), CHECK(owner IN(a,b))
);
CREATE INDEX links_by_b ON social_links(b,a);
CREATE TABLE social_ops(
 uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, request TEXT NOT NULL, signature TEXT NOT NULL,
 expires INTEGER NOT NULL, PRIMARY KEY(uid,request)
);
CREATE INDEX expired_social_ops ON social_ops(expires);
CREATE TABLE friend_tables(
 id TEXT PRIMARY KEY, version INTEGER NOT NULL, host TEXT REFERENCES users(id),
 seen INTEGER NOT NULL, expires INTEGER NOT NULL,
 seats TEXT NOT NULL CHECK(json_array_length(seats) BETWEEN 4 AND 8),
 game TEXT NOT NULL CHECK(json_valid(game)),
 writer TEXT NOT NULL, request TEXT NOT NULL, signature TEXT NOT NULL
);
CREATE INDEX table_expiry ON friend_tables(expires);
CREATE TABLE table_members(
 uid TEXT PRIMARY KEY REFERENCES users(id), room TEXT NOT NULL REFERENCES friend_tables(id) ON DELETE CASCADE,
 seat INTEGER NOT NULL, UNIQUE(room,seat)
);
CREATE TABLE table_invites(
 ticket TEXT PRIMARY KEY, target TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 room TEXT NOT NULL REFERENCES friend_tables(id) ON DELETE CASCADE,
 seat INTEGER NOT NULL, stamp TEXT NOT NULL, expires INTEGER NOT NULL,
 UNIQUE(room,target), UNIQUE(room,seat)
);
CREATE INDEX invitations_by_target ON table_invites(target,expires);
CREATE INDEX invitations_by_link ON table_invites(stamp);
-- Persist receipts in the same statement as the change. No cards or responses in receipts.
CREATE TRIGGER link_created AFTER INSERT ON social_links BEGIN
 INSERT INTO social_ops VALUES(NEW.writer,NEW.request,NEW.signature,unixepoch()+900);
END;
CREATE TRIGGER link_changed AFTER UPDATE ON social_links BEGIN
 DELETE FROM table_invites WHERE stamp=OLD.stamp;
 INSERT INTO social_ops VALUES(NEW.writer,NEW.request,NEW.signature,unixepoch()+900);
END;
CREATE TRIGGER table_created AFTER INSERT ON friend_tables BEGIN
 INSERT INTO table_members VALUES(NEW.host,NEW.id,0);
 INSERT INTO social_ops VALUES(NEW.writer,NEW.request,NEW.signature,unixepoch()+900);
END;
CREATE TRIGGER table_changed AFTER UPDATE OF version ON friend_tables BEGIN
 INSERT INTO social_ops VALUES(NEW.writer,NEW.request,NEW.signature,unixepoch()+900);
END;
-- No membership rewrites on bets. A user can occupy only one table and one seat.
CREATE TRIGGER table_layout AFTER UPDATE OF seats ON friend_tables WHEN OLD.seats<>NEW.seats BEGIN
 DELETE FROM table_members WHERE room=NEW.id;
 DELETE FROM table_invites WHERE room=NEW.id;
 INSERT INTO table_members(uid,room,seat)
  SELECT json_extract(value,'$.uid'),NEW.id,key FROM json_each(NEW.seats)
  WHERE json_extract(value,'$.uid') IS NOT NULL;
 INSERT INTO table_invites(ticket,target,room,seat,stamp,expires)
  SELECT json_extract(j.value,'$.ticket'),json_extract(j.value,'$.target'),NEW.id,j.key,l.stamp,json_extract(j.value,'$.expires')
  FROM json_each(NEW.seats) j JOIN social_links l ON l.stamp=json_extract(j.value,'$.stamp')
  WHERE l.state='friend' AND json_extract(j.value,'$.expires')>unixepoch();
END;
