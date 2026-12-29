from ..storage.catalog import list_cards


class History:
    def recent(self):
        return list_cards()[-3:]

    def count(self):
        return len(list_cards())
