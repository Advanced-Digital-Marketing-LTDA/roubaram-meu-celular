package br.com.roubarammeucelular.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.ByteBuffer

/** The relay this phone is paired with, and the id it knows the phone by. */
data class Pairing(val origin: String, val phoneId: String)

/** Keeps the pairing and the last request number in [folder]. Use one store per folder. */
class PairingStore(folder: File) {
    private val pairingFile = File(folder, "pairing.json")
    private val newFile = File(folder, "pairing.json.new")
    private val numberFile = File(folder, "request-number")

    /** Gives null when the phone is not paired. */
    fun read(): Pairing? {
        if (!pairingFile.exists()) return null
        val saved = Json.parseToJsonElement(pairingFile.readText()).jsonObject
        return Pairing(saved.getValue("origin").jsonPrimitive.content, saved.getValue("phoneId").jsonPrimitive.content)
    }

    fun save(pairing: Pairing) {
        writeNumber(0)
        val json = buildJsonObject {
            put("origin", pairing.origin)
            put("phoneId", pairing.phoneId)
        }
        write(newFile, json.toString().encodeToByteArray())
        if (!newFile.renameTo(pairingFile)) throw IOException("Cannot replace $pairingFile")
    }

    /**
     * Gives a request number that was never given before. It is on the disk before it is used, so a crash or a dead
     * battery can skip a number but never repeat one, which the relay would refuse.
     */
    @Synchronized
    fun nextNumber(): Long {
        val number = ByteBuffer.wrap(numberFile.readBytes()).long + 1
        writeNumber(number)
        return number
    }

    private fun writeNumber(number: Long) {
        val bytes = ByteArray(Long.SIZE_BYTES)
        ByteBuffer.wrap(bytes).putLong(number)
        write(numberFile, bytes)
    }

    /** Returns once the bytes have reached the disk. */
    private fun write(file: File, bytes: ByteArray) = RandomAccessFile(file, "rwd").use {
        it.setLength(bytes.size.toLong())
        it.write(bytes)
    }
}
