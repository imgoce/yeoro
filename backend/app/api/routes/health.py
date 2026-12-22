from fastapi import APIRouter

from app.db.startup import is_database_ready

router = APIRouter(prefix="/health", tags=["health"])


@router.get("")
def health_check() -> dict[str, str]:
    """서버가 살아 있는지 알려준다. DB에는 접속하지 않으므로 DB가 죽어도 200이다.

    database 값은 마지막으로 확인한 상태다 — "waiting"이면 DB에 아직 연결하지 못한 것이다.
    """
    return {"status": "ok", "database": "ready" if is_database_ready() else "waiting"}
