"""Keep an immutable source and a parent link for each saved note version."""

import sqlcipher3


def migrate(cursor: sqlcipher3.Cursor, _db: sqlcipher3.Connection) -> None:
    """Backfill pre-existing notes and capture changes from every writer."""
    cursor.execute("ALTER TABLE encounters ADD COLUMN revision_origin TEXT DEFAULT 'manual'")
    cursor.execute("ALTER TABLE encounters ADD COLUMN restored_from INTEGER")
    cursor.execute("""
        CREATE TABLE encounter_sources(
            id INTEGER PRIMARY KEY AUTOINCREMENT, encounter_id INTEGER NOT NULL,
            raw_transcription TEXT)
    """)
    cursor.execute("""
        CREATE TABLE encounter_revisions(
            revision_id INTEGER PRIMARY KEY AUTOINCREMENT, encounter_id INTEGER NOT NULL,
            source_id INTEGER NOT NULL REFERENCES encounter_sources(id),
            parent_revision_id INTEGER REFERENCES encounter_revisions(revision_id),
            origin TEXT NOT NULL, restored_from INTEGER REFERENCES encounter_revisions(revision_id),
            template_key TEXT, template_data TEXT, note_citations TEXT,
            saved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)
    """)
    cursor.execute(
        "CREATE INDEX revision_history ON encounter_revisions(encounter_id, revision_id)"
    )
    cursor.execute("CREATE INDEX source_history ON encounter_sources(encounter_id, id)")
    cursor.execute("""
        INSERT INTO encounter_sources(encounter_id,raw_transcription)
        SELECT id,raw_transcription FROM encounters
    """)
    cursor.execute("""
        INSERT INTO encounter_revisions(encounter_id,source_id,origin,template_key,
                                        template_data,note_citations)
        SELECT e.id,s.id,'imported',e.template_key,e.template_data,e.note_citations
        FROM encounters e JOIN encounter_sources s ON s.encounter_id=e.id
    """)
    for event, condition in (
        ("INSERT", ""),
        (
            "UPDATE",
            """WHEN NEW.raw_transcription IS NOT OLD.raw_transcription
                      OR NEW.template_data IS NOT OLD.template_data
                      OR NEW.template_key IS NOT OLD.template_key
                      OR NEW.note_citations IS NOT OLD.note_citations""",
        ),
    ):
        cursor.execute(f"""
            CREATE TRIGGER snapshot_{event} AFTER {event} ON encounters {condition}
            BEGIN
              INSERT INTO encounter_sources(encounter_id, raw_transcription)
              SELECT NEW.id, NEW.raw_transcription
              WHERE NOT EXISTS (SELECT 1 FROM encounter_sources
                 WHERE encounter_id=NEW.id AND raw_transcription IS NEW.raw_transcription);
              INSERT INTO encounter_revisions(encounter_id,source_id,parent_revision_id,
                origin,restored_from,template_key,template_data,note_citations)
              VALUES(NEW.id, (SELECT id FROM encounter_sources WHERE encounter_id=NEW.id
                  AND raw_transcription IS NEW.raw_transcription),
                (SELECT MAX(revision_id) FROM encounter_revisions WHERE encounter_id=NEW.id),
                NEW.revision_origin,NEW.restored_from,NEW.template_key,NEW.template_data,NEW.note_citations);
            END
        """)
    cursor.execute("""
        CREATE TRIGGER delete_history AFTER DELETE ON encounters BEGIN
          DELETE FROM encounter_revisions WHERE encounter_id=OLD.id;
          DELETE FROM encounter_sources WHERE encounter_id=OLD.id;
        END
    """)
