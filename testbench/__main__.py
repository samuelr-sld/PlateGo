"""`python -m testbench` -> serve the testbench on http://127.0.0.1:8000 (host/port: TESTBENCH_HOST / TESTBENCH_PORT)."""
import logging

import uvicorn

from .config import Settings

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    s = Settings()
    if s.host not in ("127.0.0.1", "localhost", "::1"):
        # The scanner (e.g. on the Raspberry Pi) has its own token: the phone's scanner settings need both values.
        from ai_gateway.app import load_token
        print(f"\n  PlateGo scanner\n  Address for the app : http://{s.host}:{s.port}\n  Pairing token       : {load_token()}\n", flush=True)
    uvicorn.run("testbench.main:app", host=s.host, port=s.port, log_level="info")
