package com.paperbridge.android

import android.app.KeyguardManager
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.system.Os
import android.util.AtomicFile
import androidx.room.Room
import net.zetetic.database.sqlcipher.SQLiteDatabase
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory
import java.io.File
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class ProtectedMemory(private val context: Context) {
    private val envelope = AtomicFile(File(context.noBackupFilesDir, "memory-key-v1"))
    private val legacy = context.getDatabasePath(LEGACY)
    private val target = context.getDatabasePath(SEALED)

    fun open(recoveryCode: String?): Pair<MemoryDatabase, String?> {
        check(!context.getSystemService(KeyguardManager::class.java).isDeviceLocked)
        System.loadLibrary("sqlcipher")
        val needsCode = !target.exists()
        val existingKey = envelope.baseFile.exists()
        val generated = !existingKey && !target.exists() && recoveryCode == null
        val password = when {
            recoveryCode != null -> {
                require(target.exists() && recoveryCode.matches(Regex("[a-f0-9]{64}")))
                recoveryCode
            }
            existingKey -> loadPassword()
            generated -> ByteArray(32).also(SecureRandom()::nextBytes).joinToString("") { "%02x".format(it) }
            else -> error("Protected database key is unavailable")
        }
        if (generated) savePassword(password)
        if (!target.exists() && legacy.exists()) migrate(password)
        if (target.exists()) verifyKey(target, password)
        val db = builder(SEALED).openHelperFactory(SupportOpenHelperFactory(password.toByteArray())).build()
        try {
            db.openHelper.writableDatabase.query("SELECT count(*) FROM notes").use { check(it.moveToFirst()) }
            if (legacy.exists()) check(context.deleteDatabase(LEGACY))
            if (recoveryCode != null) savePassword(password)
            return db to password.takeIf { needsCode }
        } catch (failure: Exception) {
            db.close()
            throw failure
        }
    }

    private fun builder(name: String) = Room.databaseBuilder(context, MemoryDatabase::class.java, name)
        .addMigrations(MemoryDatabase.migration, MemoryDatabase.resolutionMigration)

    private fun verifyKey(file: File, password: String) {
        SQLiteDatabase.openDatabase(file.path, password, null, SQLiteDatabase.OPEN_READONLY, { _, _ -> }, null).use { existing ->
            existing.rawQuery("SELECT count(*) FROM sqlite_master", emptyArray<String>()).use { schema ->
                check(schema.moveToFirst())
            }
        }
    }

    private fun migrate(password: String) {
        context.deleteDatabase(STAGING)
        val staged = context.getDatabasePath(STAGING)
        check(staged.parentFile?.isDirectory == true)
        SQLiteDatabase.openOrCreateDatabase(staged, password, null, null, null).use { copy ->
            copy.execSQL("ATTACH DATABASE ? AS legacy KEY ''", arrayOf(legacy.path))
            val version = copy.rawQuery("PRAGMA legacy.user_version", emptyArray<String>()).use { schema ->
                check(schema.moveToFirst())
                schema.getInt(0)
            }
            copy.rawQuery("SELECT sqlcipher_export('main', 'legacy')", emptyArray<String>()).use { export ->
                check(export.moveToFirst())
            }
            copy.version = version
            copy.rawQuery("PRAGMA integrity_check", emptyArray<String>()).use { integrity ->
                check(integrity.moveToFirst() && integrity.getString(0) == "ok")
            }
        }
        val stagedDb = builder(STAGING).setJournalMode(androidx.room.RoomDatabase.JournalMode.TRUNCATE)
            .openHelperFactory(SupportOpenHelperFactory(password.toByteArray())).build()
        try {
            stagedDb.openHelper.writableDatabase.query("SELECT count(*) FROM notes").use { check(it.moveToFirst()) }
        } finally {
            stagedDb.close()
        }
        Os.rename(staged.path, target.path)
        context.deleteDatabase(STAGING)
    }

    private fun keyStore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun loadPassword(): String {
        val key = keyStore().getKey(ALIAS, null) as? SecretKey ?: error("Missing device key")
        val bytes = envelope.readFully()
        check(bytes.size == 12 + 64 + 16)
        return Cipher.getInstance("AES/GCM/NoPadding").run {
            init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
            updateAAD(ALIAS.toByteArray())
            doFinal(bytes.copyOfRange(12, bytes.size)).toString(Charsets.UTF_8)
        }
    }

    fun recoveryCode(): String {
        check(!context.getSystemService(KeyguardManager::class.java).isDeviceLocked)
        return loadPassword()
    }

    private fun savePassword(password: String) {
        val key = keyStore().getKey(ALIAS, null) as? SecretKey
            ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
                init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setKeySize(256)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build())
                generateKey()
            }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply {
            init(Cipher.ENCRYPT_MODE, key)
            updateAAD(ALIAS.toByteArray())
        }
        val bytes = cipher.iv + cipher.doFinal(password.toByteArray())
        val stream = envelope.startWrite()
        try {
            stream.write(bytes)
            envelope.finishWrite(stream)
        } catch (failure: Exception) {
            envelope.failWrite(stream)
            throw failure
        }
    }

    companion object {
        const val LEGACY = "paperbridge-memory.db"
        const val SEALED = "paperbridge-memory.secure.db"
        private const val STAGING = "paperbridge-memory.migration.db"
        private const val ALIAS = "paperbridge-memory-key-v1"
    }
}
