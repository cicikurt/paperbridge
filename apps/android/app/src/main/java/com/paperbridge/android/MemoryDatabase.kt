package com.paperbridge.android

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Insert
import androidx.room.Index
import androidx.room.ColumnInfo
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Upsert
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "notes")
internal data class NoteRow(
    @PrimaryKey val id: String,
    val markdown: String,
    val revision: Long,
    val deleted: Boolean,
    val updatedAt: String,
    val sourceDevices: String,
)

@Entity(
    tableName = "fact_projections",
    primaryKeys = ["noteId", "factId"],
    foreignKeys = [ForeignKey(
        entity = NoteRow::class,
        parentColumns = ["id"],
        childColumns = ["noteId"],
        onDelete = ForeignKey.CASCADE,
    )],
)
internal data class FactProjection(
    val noteId: String,
    val factId: String,
    val position: Int,
    val factJson: String,
)

@Entity(tableName = "outbox", indices = [Index(value = ["connectionId", "noteId", "stage"], unique = true)])
internal data class PendingMemory(
    val noteId: String,
    @PrimaryKey val opId: String,
    val connectionId: String,
    val stage: String,
    val payload: String,
    @ColumnInfo(defaultValue = "'push'") val kind: String = "push",
    val baseRevision: Long? = null,
)

@Entity(tableName = "hub_connection")
internal data class HubConnection(
    @PrimaryKey val slot: Int = 0,
    val id: String,
    val origin: String,
    val deviceId: String,
    val expiresAt: String,
    val tokenAlias: String,
    val tokenIv: ByteArray,
    val tokenCiphertext: ByteArray,
    val enabled: Boolean = false,
    val epoch: Long? = null,
    val reconciled: Boolean = false,
    val cursor: String = "0",
    val status: String = "",
    val retryCount: Int = 0,
    val retryAt: Long = 0,
    val observedEpoch: Long? = null,
)

@Entity(tableName = "note_sync", primaryKeys = ["connectionId", "noteId"])
internal data class NoteSync(
    val connectionId: String,
    val noteId: String,
    val hubRevision: Long,
    val localRevision: Long,
    val updatedBy: String?,
)

@Entity(tableName = "sync_conflicts", primaryKeys = ["connectionId", "noteId"])
internal data class SyncConflict(
    val connectionId: String,
    val noteId: String,
    val reason: String,
    val opId: String?,
    val candidate: String?,
    val hubRevision: Long,
    val updatedBy: String?,
    val resolutionOpId: String? = null,
)

@Entity(tableName = "vault_meta")
internal data class VaultMeta(
    @PrimaryKey val id: Int = 0,
    val vaultEpoch: Long,
    @ColumnInfo(defaultValue = "0") val fence: Long = 0,
)

@Dao
internal interface MemoryDao {
    @Query("SELECT * FROM notes WHERE id = :id")
    suspend fun note(id: String): NoteRow?

    @Query("SELECT * FROM notes WHERE deleted = 0 ORDER BY updatedAt DESC, id")
    fun observeNotes(): Flow<List<NoteRow>>

    @Query("SELECT * FROM notes WHERE deleted = 0")
    suspend fun activeNotes(): List<NoteRow>

    @Upsert
    suspend fun putNote(note: NoteRow)

    @Query("DELETE FROM notes")
    suspend fun clearNotes()

    @Query("DELETE FROM notes WHERE id IN (SELECT noteId FROM note_sync WHERE connectionId = :connection)")
    suspend fun removeAssociatedNotes(connection: String)

    @Query("SELECT * FROM fact_projections ORDER BY noteId, position")
    suspend fun projections(): List<FactProjection>

    @Insert
    suspend fun putProjections(facts: List<FactProjection>)

    @Query("DELETE FROM fact_projections WHERE noteId = :id")
    suspend fun removeProjections(id: String)

    @Query("DELETE FROM fact_projections")
    suspend fun clearProjections()

    @Query("SELECT * FROM outbox ORDER BY rowid")
    suspend fun pending(): List<PendingMemory>

    @Query("SELECT * FROM outbox WHERE connectionId = :connection AND noteId = :id ORDER BY rowid")
    suspend fun pending(connection: String, id: String): List<PendingMemory>

    @Query("""SELECT * FROM outbox WHERE connectionId = :connection AND stage IN ('FROZEN', 'PENDING')
        AND NOT EXISTS (SELECT 1 FROM sync_conflicts c WHERE c.connectionId = :connection
            AND c.noteId = outbox.noteId AND (c.resolutionOpId IS NULL OR c.resolutionOpId != outbox.opId))
        ORDER BY CASE stage WHEN 'FROZEN' THEN 0 ELSE 1 END, rowid LIMIT 1""")
    suspend fun nextPending(connection: String): PendingMemory?

    @Insert
    suspend fun putPending(pending: PendingMemory)

    @Query("SELECT * FROM outbox WHERE opId = :opId")
    suspend fun operation(opId: String): PendingMemory?

    @Query("DELETE FROM outbox WHERE opId = :opId")
    suspend fun removeOperation(opId: String)

    @Query("DELETE FROM outbox WHERE noteId = :id AND stage != 'FROZEN'")
    suspend fun removeUnsent(id: String)

    @Query("DELETE FROM outbox")
    suspend fun clearPending()

    @Query("DELETE FROM outbox WHERE connectionId = :connection")
    suspend fun removeConnectionOperations(connection: String)

    @Query("DELETE FROM outbox WHERE noteId = :id AND stage != 'FROZEN' AND connectionId IN ('', :connection)")
    suspend fun removeReviewIntents(connection: String, id: String)

    @Query("SELECT vaultEpoch FROM vault_meta WHERE id = 0")
    suspend fun vaultEpoch(): Long?

    @Query("SELECT * FROM vault_meta WHERE id = 0")
    suspend fun vault(): VaultMeta?

    @Upsert
    suspend fun putVault(meta: VaultMeta)

    @Query("SELECT * FROM hub_connection WHERE slot = 0")
    suspend fun connection(): HubConnection?

    @Query("SELECT * FROM hub_connection WHERE slot = 0")
    fun observeConnection(): Flow<HubConnection?>

    @Upsert
    suspend fun putConnection(connection: HubConnection)

    @Query("SELECT * FROM note_sync WHERE connectionId = :connection AND noteId = :note")
    suspend fun mapping(connection: String, note: String): NoteSync?

    @Query("SELECT * FROM note_sync")
    fun observeMappings(): Flow<List<NoteSync>>

    @Query("SELECT s.* FROM note_sync s JOIN notes n ON n.id = s.noteId WHERE n.deleted = 1")
    fun observeTombstones(): Flow<List<NoteSync>>

    @Upsert
    suspend fun putMapping(mapping: NoteSync)

    @Query("DELETE FROM note_sync")
    suspend fun clearMappings()

    @Query("DELETE FROM note_sync WHERE connectionId = :connection")
    suspend fun removeMappings(connection: String)

    @Query("""SELECT n.id, n.revision FROM notes n
        JOIN note_sync s ON n.id = s.noteId WHERE s.connectionId = :connection ORDER BY n.id""")
    suspend fun associatedNotes(connection: String): List<LocalVersion>

    @Query("SELECT * FROM sync_conflicts WHERE connectionId = :connection AND noteId = :note")
    suspend fun conflict(connection: String, note: String): SyncConflict?

    @Query("SELECT * FROM sync_conflicts")
    fun observeConflicts(): Flow<List<SyncConflict>>

    @Upsert
    suspend fun putConflict(conflict: SyncConflict)

    @Query("UPDATE sync_conflicts SET candidate = NULL WHERE noteId = :id")
    suspend fun removeCandidate(id: String)

    @Query("DELETE FROM sync_conflicts")
    suspend fun clearConflicts()

    @Query("DELETE FROM sync_conflicts WHERE connectionId = :connection AND noteId = :note")
    suspend fun removeConflict(connection: String, note: String)

    @Query("DELETE FROM sync_conflicts WHERE connectionId = :connection OR noteId IN (SELECT noteId FROM note_sync WHERE connectionId = :connection)")
    suspend fun removeConnectionConflicts(connection: String)

    @Query("SELECT * FROM outbox WHERE connectionId != ''")
    fun observePending(): Flow<List<PendingMemory>>
}

@Database(
    entities = [NoteRow::class, FactProjection::class, PendingMemory::class, VaultMeta::class,
        HubConnection::class, NoteSync::class, SyncConflict::class],
    version = 3,
)
internal abstract class MemoryDatabase : RoomDatabase() {
    abstract fun memory(): MemoryDao

    companion object {
        val migration = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE vault_meta ADD COLUMN fence INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE outbox RENAME TO old_outbox")
                db.execSQL("CREATE TABLE outbox (noteId TEXT NOT NULL, opId TEXT NOT NULL PRIMARY KEY, connectionId TEXT NOT NULL, stage TEXT NOT NULL, payload TEXT NOT NULL)")
                db.execSQL("CREATE UNIQUE INDEX index_outbox_connectionId_noteId_stage ON outbox (connectionId, noteId, stage)")
                db.query("SELECT noteId, opId, payload FROM old_outbox").use { rows ->
                    while (rows.moveToNext()) {
                        val memory = MemoryContract.decodeSync(rows.getString(2)).memory
                        db.execSQL("INSERT INTO outbox VALUES (?, ?, '', 'UNBOUND', ?)",
                            arrayOf(rows.getString(0), rows.getString(1), MemoryContract.encode(memory)))
                    }
                }
                db.execSQL("DROP TABLE old_outbox")
                db.execSQL("""CREATE TABLE hub_connection (
                    slot INTEGER NOT NULL PRIMARY KEY, id TEXT NOT NULL, origin TEXT NOT NULL,
                    deviceId TEXT NOT NULL, expiresAt TEXT NOT NULL, tokenAlias TEXT NOT NULL,
                    tokenIv BLOB NOT NULL, tokenCiphertext BLOB NOT NULL, enabled INTEGER NOT NULL,
                    epoch INTEGER, reconciled INTEGER NOT NULL, cursor TEXT NOT NULL, status TEXT NOT NULL,
                    retryCount INTEGER NOT NULL, retryAt INTEGER NOT NULL)""")
                db.execSQL("""CREATE TABLE note_sync (
                    connectionId TEXT NOT NULL, noteId TEXT NOT NULL, hubRevision INTEGER NOT NULL,
                    localRevision INTEGER NOT NULL, updatedBy TEXT, PRIMARY KEY(connectionId, noteId))""")
                db.execSQL("""CREATE TABLE sync_conflicts (
                    connectionId TEXT NOT NULL, noteId TEXT NOT NULL, reason TEXT NOT NULL,
                    opId TEXT, candidate TEXT, hubRevision INTEGER NOT NULL, updatedBy TEXT,
                    PRIMARY KEY(connectionId, noteId))""")
            }
        }

        val resolutionMigration = object : Migration(2, 3) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE outbox ADD COLUMN kind TEXT NOT NULL DEFAULT 'push'")
                db.execSQL("ALTER TABLE outbox ADD COLUMN baseRevision INTEGER")
                db.execSQL("ALTER TABLE sync_conflicts ADD COLUMN resolutionOpId TEXT")
                db.execSQL("ALTER TABLE hub_connection ADD COLUMN observedEpoch INTEGER")
            }
        }

        private var instance: MemoryDatabase? = null

        @Synchronized
        fun prepare(context: Context, recoveryCode: String? = null): String? {
            if (instance != null) return null
            val app = context.applicationContext
            if (BuildConfig.PROTECTED_MEMORY) {
                val (database, code) = ProtectedMemory(app).open(recoveryCode)
                instance = database
                return code
            }
            check(!app.getDatabasePath(ProtectedMemory.SEALED).exists())
            instance = Room.databaseBuilder(app, MemoryDatabase::class.java, ProtectedMemory.LEGACY)
                .addMigrations(migration, resolutionMigration)
                .build()
            return null
        }

        @Synchronized
        fun open(context: Context): MemoryDatabase {
            prepare(context)
            return checkNotNull(instance)
        }
    }
}
