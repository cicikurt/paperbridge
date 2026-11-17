package com.paperbridge.android

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Insert
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Upsert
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

@Entity(tableName = "outbox")
internal data class PendingMemory(
    @PrimaryKey val noteId: String,
    val opId: String,
    val payload: String,
)

@Entity(tableName = "vault_meta")
internal data class VaultMeta(
    @PrimaryKey val id: Int = 0,
    val vaultEpoch: Long,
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

    @Query("SELECT * FROM fact_projections ORDER BY noteId, position")
    suspend fun projections(): List<FactProjection>

    @Insert
    suspend fun putProjections(facts: List<FactProjection>)

    @Query("DELETE FROM fact_projections WHERE noteId = :id")
    suspend fun removeProjections(id: String)

    @Query("DELETE FROM fact_projections")
    suspend fun clearProjections()

    @Query("SELECT EXISTS (SELECT 1 FROM outbox WHERE noteId = :id)")
    suspend fun hasPending(id: String): Boolean

    @Query("SELECT * FROM outbox")
    suspend fun pending(): List<PendingMemory>

    @Insert
    suspend fun putPending(pending: PendingMemory)

    @Query("DELETE FROM outbox WHERE noteId = :id")
    suspend fun removePending(id: String)

    @Query("DELETE FROM outbox")
    suspend fun clearPending()

    @Query("SELECT vaultEpoch FROM vault_meta WHERE id = 0")
    suspend fun vaultEpoch(): Long?

    @Upsert
    suspend fun putVault(meta: VaultMeta)
}

@Database(
    entities = [NoteRow::class, FactProjection::class, PendingMemory::class, VaultMeta::class],
    version = 1,
)
internal abstract class MemoryDatabase : RoomDatabase() {
    abstract fun memory(): MemoryDao

    companion object {
        private var instance: MemoryDatabase? = null

        @Synchronized
        fun open(context: Context): MemoryDatabase = instance
            ?: Room.databaseBuilder(context.applicationContext, MemoryDatabase::class.java, "paperbridge-memory.db")
                .build().also { instance = it }
    }
}
