from ..storage.catalog import write_card
from ..storage.metadata import fetch_metadata


def save_card(card):
    card_id = write_card(card)
    try:
        metadata = fetch_metadata(card_id)
    except TimeoutError:
        metadata = None
    return {"id": card_id, "metadata": metadata}
