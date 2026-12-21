import os
import threading

import uvicorn

from config import PANEL_HOST, PANEL_PORT


def run_panel() -> None:
    config = uvicorn.Config("admin_api:app", host=PANEL_HOST, port=PANEL_PORT, reload=False, log_level="info")
    server = uvicorn.Server(config)
    server.run()


if __name__ == "__main__":
    # Ensure working dir is project root (for static/ and bot.db)
    os.chdir(os.path.dirname(os.path.abspath(__file__)))

    t = threading.Thread(target=run_panel, daemon=True)
    t.start()

    # Run bot in main thread (PTB uses signals)
    from bot import run_bot

    run_bot()
