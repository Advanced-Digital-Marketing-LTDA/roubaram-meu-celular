package br.com.roubarammeucelular.core

import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.security.MessageDigest
import kotlin.io.encoding.Base64

/** The phone's P-256 key. The relay's README describes what it signs. */
interface PhoneKey {
    /** As SPKI DER. */
    val publicKey: ByteArray

    /** Gives a DER ECDSA signature made with SHA-256. */
    fun sign(text: ByteArray): ByteArray
}

private fun PhoneKey.signLines(vararg lines: Any): String = Base64.encode(sign(lines.joinToString("\n").encodeToByteArray()))

private fun sha256Hex(data: ByteArray): String {
    val hash = ByteArray(32)
    val sha256 = MessageDigest.getInstance("SHA-256")
    sha256.update(data)
    sha256.digest(hash, 0, hash.size)
    return hash.toHexString()
}

/** The body that asks the relay to pair the phone holding [key]. */
fun pairingBody(code: String, key: PhoneKey): ByteArray {
    val publicKey = Base64.encode(key.publicKey)
    return buildJsonObject {
        put("code", code)
        put("publicKey", publicKey)
        put("signature", key.signLines("RMC1-PAIR", code, publicKey))
    }.toString().encodeToByteArray()
}

/** The headers that sign a paired phone's request. [path] includes the query. Take each [number] from [PairingStore.nextNumber]. */
fun signedHeaders(key: PhoneKey, phoneId: String, number: Long, method: String, path: String, body: ByteArray): Map<String, String> = mapOf(
    "x-rmc-phone" to phoneId,
    "x-rmc-number" to number.toString(),
    "x-rmc-signature" to key.signLines("RMC1", method, path, phoneId, number, sha256Hex(body))
)
