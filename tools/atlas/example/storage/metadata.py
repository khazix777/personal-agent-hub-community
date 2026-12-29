covers = {}


def fetch_metadata(card_id):
    if card_id not in covers:
        raise TimeoutError("封面服务超时")
    return covers[card_id]


def put_cover(card_id, cover):
    covers[card_id] = cover
