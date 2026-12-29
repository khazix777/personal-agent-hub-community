cards = []


def write_card(card):
    if not card:
        raise TimeoutError("写入超时")
    cards.append(card)
    return len(cards)


def list_cards():
    return cards.copy()
