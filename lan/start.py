"""Invoked by npm run start:lan with the repository's isolated Python."""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.app.lan_server import main

if __name__ == "__main__":
    sys.exit(main(ROOT, sys.argv[1], sys.argv[2:]))
