import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.routing import BaseRoute, Match, Mount
from starlette.types import ASGIApp, Receive, Scope, Send

from app.config import settings
from app.db import SessionLocal, init_db
from app.embeddings import sync_semantic_embeddings
from app.mcp_server import create_mcp_asgi_app, mcp_server
from app.routers import auth as auth_router
from app.routers import bonus as bonus_router
from app.routers import chat as chat_router
from app.routers import commerce as commerce_router
from app.routers import support as support_router
from app.simulator import run_simulator_loop


class ExactASGIRoute(BaseRoute):
    """Routes exact HTTP path(s) directly to a raw ASGI app (prevents 307 redirects on /mcp)."""

    def __init__(self, paths: tuple[str, ...], app: ASGIApp) -> None:
        self.paths = set(paths)
        self.app = app

    def matches(self, scope: Scope) -> tuple[Match, Scope]:
        if scope["type"] == "http" and scope.get("path") in self.paths:
            return Match.FULL, {}
        return Match.NONE, {}

    async def handle(self, scope: Scope, receive: Receive, send: Send) -> None:
        await self.app(scope, receive, send)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    try:
        with SessionLocal() as db:
            sync_semantic_embeddings(db)
            if settings.seed_demo_users:
                from scripts.seed import seed_demo_users

                seed_demo_users(db)
    except Exception:
        pass
    stop_event = asyncio.Event()
    sim_task = None
    if settings.simulator_enabled:
        sim_task = asyncio.create_task(run_simulator_loop(stop_event))
    async with mcp_server.session_manager.run():
        try:
            yield
        finally:
            stop_event.set()
            if sim_task is not None:
                sim_task.cancel()
                try:
                    await sim_task
                except asyncio.CancelledError:
                    pass


def create_app() -> FastAPI:
    app = FastAPI(
        title="Twiggy & Genie API",
        version="0.1.0",
        description="Twiggy Commerce API, Streamable HTTP MCP Server, and Genie Web Agent",
        lifespan=lifespan,
    )

    cors_origins = [
        o.strip()
        for o in (
            f"{settings.frontend_origin},"
            "http://localhost:3000,http://127.0.0.1:3000,"
            "http://localhost:6274,http://127.0.0.1:6274"
        ).split(",")
        if o.strip()
    ]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(dict.fromkeys(cors_origins)),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Mcp-Session-Id"],
    )

    app.include_router(auth_router.router)
    app.include_router(commerce_router.router)
    app.include_router(chat_router.router)
    app.include_router(bonus_router.router)
    app.include_router(support_router.router)

    # Mount Streamable HTTP MCP server at /mcp (exact match avoids 307 trailing-slash redirects)
    mcp_app = create_mcp_asgi_app()
    app.router.routes.append(ExactASGIRoute(("/mcp", "/mcp/"), mcp_app))

    @app.get("/health", tags=["health"])
    def health() -> dict:
        return {"status": "ok", "service": "twiggy-genie", "mcp_endpoint": "/mcp"}

    return app


app = create_app()
