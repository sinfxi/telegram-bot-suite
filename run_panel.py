import uvicorn
from config import PANEL_HOST, PANEL_PORT

if __name__ == "__main__":
    uvicorn.run("admin_api:app", host=PANEL_HOST, port=PANEL_PORT, reload=False)
