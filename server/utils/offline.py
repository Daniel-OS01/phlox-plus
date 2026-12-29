"""Opt-in manual writing mode for the managed desktop server."""

import os
import re
import sys

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

OFFLINE = os.environ.get("PHLOX_OFFLINE", "") not in {"", "0", "false"}

# Only audited local reads and writes are available. New endpoints default to denied.
_READS = re.compile(
    r"/api/(?:auth/me|config/(?:status|user|global|options|prompts|capabilities)"
    r"|templates(?:/[\w.-]+)?|letter/(?:templates|fetch-letter)"
    r"|note/(?:list|search|consent|id/\d+(?:/revisions)?|outstanding-jobs|incomplete-jobs-count)"
    r"|dashboard/(?:todos|health))"
)
_WRITES = re.compile(
    r"/api/(?:config/user(?:/mark_splash_complete)?|templates/default/[\w.-]+|note/save|note/draft/(?:read|write|delete))"
)


class OfflineRoutes:
    """Reject network-capable operations before consuming the request body."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        if scope["type"] == "http":
            allowed = {"GET": _READS, "POST": _WRITES}.get(scope["method"])
            if not allowed or not allowed.fullmatch(scope["path"]):
                response = JSONResponse({"detail": "Offline writing mode"}, status_code=403)
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


def _deny_outbound(event: str, _args: tuple[object, ...]) -> None:
    if event in {
        "socket.connect",
        "socket.getaddrinfo",
        "socket.gethostbyname",
        "socket.sendto",
        "socket.sendmsg",
        "subprocess.Popen",
        "os.system",
    }:
        raise PermissionError("Outbound operation disabled in offline writing mode")


def install_offline_guard() -> None:
    """Attach the irreversible audit hook only in the dedicated offline process."""
    if OFFLINE:
        sys.addaudithook(_deny_outbound)
