from ..service.save import save_card


def submit_card(card):
    try:
        row = save_card(card)
    except TimeoutError:
        return "保存失败"
    if row["metadata"] is None:
        return "已保存，稍后刷新封面"
    return "已保存"
