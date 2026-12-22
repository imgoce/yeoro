"""DB 준비(테이블 만들기)를 서버 시작과 분리한다.

예전에는 서버가 켜질 때 곧바로 DB에 접속해 테이블을 만들었다. 그래서 DB가
잠깐이라도 응답하지 않으면 서버 자체가 뜨지 못해, DB가 필요 없는 화면과
상태 확인(/health)까지 모두 503이 됐다.

지금은 접속에 실패해도 서버는 뜬다. 준비가 안 됐다는 것만 기억해 두고,
DB가 필요한 요청이 들어올 때 다시 시도한다.
"""

import logging
import threading
import time

from sqlalchemy.exc import SQLAlchemyError

from app.db.base import Base
from app.db.session import engine

logger = logging.getLogger("uvicorn.error")

# 실패한 뒤 이 시간 안에는 다시 접속하지 않는다 (요청마다 8초씩 기다리지 않도록)
RETRY_INTERVAL_SEC = 15

_lock = threading.Lock()
_ready = False
_last_try = 0.0


def is_database_ready() -> bool:
    return _ready


def prepare_database(force: bool = False) -> bool:
    """테이블을 만들어 둔다. 이미 끝났으면 바로 True, 실패하면 기록만 남기고 False."""
    global _ready, _last_try
    if _ready:
        return True
    with _lock:
        if _ready:
            return True
        if not force and time.monotonic() - _last_try < RETRY_INTERVAL_SEC:
            return False
        try:
            Base.metadata.create_all(bind=engine)
            _ready = True
            logger.info("DB 준비 완료")
        except (SQLAlchemyError, OSError) as exc:
            # 접속 주소에 비밀번호가 들어 있을 수 있어 오류 종류만 남긴다
            logger.error(
                "DB에 연결하지 못했습니다 (%s). 서버는 계속 실행되며, 로그인·여행기록은 DB가 돌아오면 다시 됩니다.",
                type(exc).__name__,
            )
        _last_try = time.monotonic()
        return _ready
