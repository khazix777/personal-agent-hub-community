"""Interactive administrator bootstrap. No password flags, files or environment variables."""
import getpass
import sqlite3
import sys
import warnings

from ..db import DEFAULT_DATABASE
from .permissions import ADMIN
from .store import Accounts, AuthError


def main():
    if len(sys.argv) != 1 or not sys.stdin.isatty():
        sys.exit("请在本机交互式终端运行，不接受命令行参数或重定向输入。")
    accounts = Accounts(DEFAULT_DATABASE)
    print(f"为本机管理员 {ADMIN} 设置 16–128 位新密码，混合字母、数字与符号。")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            password = getpass.getpass("新密码（输入不显示）：")
            if password != getpass.getpass("请再次输入新密码："):
                sys.exit("两次输入不一致，未初始化。")
        if not accounts.initialize_admin(password):
            print("管理员已初始化，未更改密码或存档。")
            return
    except AuthError as exc:
        sys.exit(str(exc))
    except (EOFError, KeyboardInterrupt, getpass.GetPassWarning):
        sys.exit("输入已取消或无法安全隐藏输入，未初始化。")
    except (OSError, sqlite3.Error):
        sys.exit("本机数据校验或写入失败。请停服检查数据目录与备份。")
    print(f"已创建本机管理员 {ADMIN}，原有牌局与余额归此账号。")


if __name__ == "__main__":
    main()
