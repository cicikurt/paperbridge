package com.paperbridge.android

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class HubTokenStore {
    @Synchronized
    fun protect(id: String, origin: String, identity: PairIdentity): HubConnection {
        val store = keyStore()
        val key = store.getKey(ALIAS, null) as? SecretKey ?: KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore",
        ).run {
            init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build())
            generateKey()
        }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        cipher.updateAAD(aad(id, origin, identity.deviceId))
        return HubConnection(id = id, origin = origin, deviceId = identity.deviceId,
            expiresAt = identity.tokenExpiresAt, tokenAlias = ALIAS, tokenIv = cipher.iv,
            tokenCiphertext = cipher.doFinal(identity.token.toByteArray()))
    }

    fun open(connection: HubConnection): String = try {
        check(connection.tokenAlias == ALIAS)
        val key = keyStore().getKey(connection.tokenAlias, null) as SecretKey
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, connection.tokenIv))
        cipher.updateAAD(aad(connection.id, connection.origin, connection.deviceId))
        cipher.doFinal(connection.tokenCiphertext).toString(Charsets.UTF_8)
    } catch (_: Exception) {
        throw HubFailure(HubIssue.AUTH)
    }

    private fun keyStore(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun aad(id: String, origin: String, deviceId: String) =
        listOf(id, origin, deviceId).joinToString("\u0000").toByteArray()

    private companion object {
        const val ALIAS = "paperbridge-hub-token-v1"
    }
}
