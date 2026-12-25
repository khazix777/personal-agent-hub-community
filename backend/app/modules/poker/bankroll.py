"""One wallet per player's game database. Transfer inside the room write transaction."""
from fastapi import HTTPException

STARTING_CHIPS = 5000


def transfer(db, key, delta):
    changed = db.execute("UPDATE poker_wallet SET chips=chips+? WHERE id=1 AND chips+? >= 0",
                         (delta, delta))
    if not changed.rowcount:
        raise HTTPException(422, "可用虚拟筹码不足，请核对余额")
    db.execute("INSERT INTO poker_wallet_entries(event,delta) VALUES (?,?)", (key, delta))


def initialize(db):
    db.execute("""CREATE TABLE IF NOT EXISTS poker_wallet (
               id INTEGER PRIMARY KEY CHECK(id=1),
               chips INTEGER NOT NULL CHECK(typeof(chips)='integer' AND chips>=0))""")
    db.execute("""CREATE TABLE IF NOT EXISTS poker_wallet_entries (
               event TEXT NOT NULL PRIMARY KEY, delta INTEGER NOT NULL CHECK(typeof(delta)='integer'))""")
    if db.execute("SELECT 1 FROM poker_wallet WHERE id=1").fetchone():
        return
    db.execute("INSERT INTO poker_wallet VALUES (1,0)")
    transfer(db, "initial", STARTING_CHIPS)
    previous = db.execute("""SELECT id,json_extract(state,'$.member'),json_extract(state,'$.balance')
                             FROM poker_rooms""").fetchall()
    for room, member, amount in previous:
        if type(amount) is not int or amount < 0:
            raise ValueError("旧牌室余额无效，无法导入个人账户")
        if member == "away":
            transfer(db, "import:"+room, amount)
        # The waiting allocation may be a nonstandard legacy amount. For active
        # seats only the saved hand owns chips; their old balance is stale.
        reserved = amount if member == "waiting" else 0
        db.execute("""UPDATE poker_rooms SET version=version+1,
                   state=json_set(json_remove(state,'$.balance'),'$.reserved',?) WHERE id=?""",
                   (reserved, room))


def summary(db):
    available, = db.execute("SELECT chips FROM poker_wallet WHERE id=1").fetchone()
    held, stack = db.execute("""SELECT
        COALESCE(SUM(CASE WHEN json_extract(state,'$.member')='waiting'
                          THEN json_extract(state,'$.reserved') ELSE 0 END),0),
        COALESCE(SUM(CASE WHEN json_extract(state,'$.member') IN ('active','leaving')
                          THEN json_extract(state,'$.hand.seats[0].stack') ELSE 0 END),0)
        FROM poker_rooms""").fetchone()
    return dict(available=available, reserved=held, stack=stack, total=available+held+stack)
