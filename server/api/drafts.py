"""Versioned private writing drafts, independent of approved revisions."""

from datetime import UTC, datetime
from uuid import uuid4

import sqlcipher3
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from server.database.core.connection import get_db
from server.utils.current_user import current_user_id, scoped

router = APIRouter(prefix="/draft")


class Scope(BaseModel):
    note_id: int | None = Field(gt=0)
    candidate: str = Field(max_length=512)


class Expected(Scope):
    version: str | None


class Draft(Expected):
    base_revision: int | None
    raw_transcription: str | None
    template_data: dict[str, str]
    template_key: str | None = None


class Receipt(BaseModel):
    version: str
    saved_at: datetime


class Saved(Draft):
    saved_at: datetime


def _key(scope: Scope) -> tuple[int, int, str]:
    user = current_user_id()
    if user is None:
        raise HTTPException(403, "An account is required")
    return user, scope.note_id or 0, "" if scope.note_id else scope.candidate


def _lookup(cursor: sqlcipher3.Cursor, scope: Scope) -> Saved | None:
    row = cursor.execute(
        "SELECT content, saved_at FROM encounter_drafts WHERE owner=? AND note_id=? AND candidate=?",
        _key(scope),
    ).fetchone()
    if not row:
        return None
    draft = Draft.model_validate_json(row[0])
    return Saved(**draft.model_dump(), saved_at=row[1])


def _compare(cursor: sqlcipher3.Cursor, request: Expected) -> None:
    existing = _lookup(cursor, request)
    if request.version != (existing.version if existing else None):
        raise HTTPException(409, "Draft changed. Review the current version.")


@router.post("/read")
def read_draft(request: Scope) -> Saved | None:
    """Read only the signed-in writer's draft."""
    with get_db().read() as cursor:
        return _lookup(cursor, request)


@router.post("/write")
def write_draft(request: Draft) -> Receipt:
    """Acknowledge only after commit, rejecting stale notes and editors."""
    receipt = Receipt(version=uuid4().hex, saved_at=datetime.now(UTC))
    with get_db().transaction() as cursor:
        _compare(cursor, request)
        if request.note_id:
            scope, params = scoped("e.created_by")
            head = cursor.execute(
                f"""SELECT MAX(r.revision_id) FROM encounters e
                JOIN encounter_revisions r ON r.encounter_id=e.id WHERE e.id=?{scope}""",
                (request.note_id, *params),
            ).fetchone()[0]
            if head is None or head != request.base_revision:
                raise HTTPException(409, "Note changed. Review the current version.")
        data = request.model_copy(update={"version": receipt.version})
        cursor.execute(
            """INSERT OR REPLACE INTO encounter_drafts
            (owner,note_id,candidate,version,saved_at,content) VALUES (?,?,?,?,?,?)""",
            (*_key(request), receipt.version, receipt.saved_at.isoformat(), data.model_dump_json()),
        )
    return receipt


@router.post("/delete")
def delete_draft(request: Expected) -> None:
    """Clear only the exact version the writer reviewed or saved."""
    with get_db().transaction() as cursor:
        _compare(cursor, request)
        cursor.execute(
            "DELETE FROM encounter_drafts WHERE owner=? AND note_id=? AND candidate=?",
            _key(request),
        )
