package br.com.roubarammeucelular.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.IOException
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.net.URLConnection
import javax.net.ssl.SSLException

/** The relay answered, and did not do what was asked. */
class RelayRefusal(val status: Int, answer: String?, cause: IOException? = null) : Exception("The relay answered $status: $answer", cause)

/** The relay could not be reached, or its answer was lost on the way: it may have done what was asked. */
class NoAnswer(cause: IOException) : Exception("The relay gave no answer", cause)

/** What to tell the person whose phone could not be paired. */
enum class PairingFailure {
    CODE_NOT_VALID, NO_ANSWER, NOT_SECURE, OTHER;

    companion object {
        fun of(error: Exception): PairingFailure = when {
            error is RelayRefusal && error.status == 403 -> CODE_NOT_VALID
            error is NoAnswer -> if (error.cause is SSLException) NOT_SECURE else NO_ANSWER
            else -> OTHER
        }
    }
}

class RelayClient(
    private val timeoutMs: Int = 20_000,
    private val open: (URL) -> URLConnection = URL::openConnection
) {
    /** Pairs the phone holding [key] and gives the id the relay knows it by. */
    fun pair(link: PairingLink, key: PhoneKey): String {
        val answer = try {
            post("${link.origin}/api/v1/pair", pairingBody(link.code, key))
        } catch (error: IOException) {
            throw NoAnswer(error)
        }
        val phoneId = Json.parseToJsonElement(answer).jsonObject["phoneId"]?.jsonPrimitive?.content
        require(phoneId != null && PHONE_ID.matches(phoneId)) { "The relay's answer holds no phone id: $answer" }
        return phoneId
    }

    private fun post(url: String, body: ByteArray): String {
        val connection = URI(url).toURL()?.let(open)
        check(connection is HttpURLConnection) { "Not an http address: $url" }
        connection.connectTimeout = timeoutMs
        connection.readTimeout = timeoutMs
        connection.instanceFollowRedirects = false
        // Makes it a POST.
        connection.doOutput = true
        // Without a fixed length, a lost answer makes HttpURLConnection send the request again by itself.
        connection.setFixedLengthStreamingMode(body.size)
        connection.setRequestProperty("Content-Type", "application/json")
        // Android asks for nothing by itself, and the relay would answer with a page that leaves out its log id.
        connection.setRequestProperty("Accept", "application/json")
        try {
            connection.outputStream.write(body)
            val status = connection.responseCode
            if (status != 201) {
                throw try {
                    RelayRefusal(status, connection.errorStream?.readBytes()?.decodeToString()?.take(500))
                } catch (error: IOException) {
                    RelayRefusal(status, "the rest was lost", error)
                }
            }
            return InputStreamReader(connection.inputStream, Charsets.UTF_8).readText()
        } finally {
            connection.disconnect()
        }
    }

    private companion object {
        val PHONE_ID = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")
    }
}

/** Pairs this phone with a relay, once. */
class PhonePairing(val store: PairingStore, private val newKey: () -> PhoneKey, private val client: RelayClient = RelayClient()) {
    /**
     * Makes a new key for each try, so a lost answer is solved by scanning a new QR code. A paired phone refuses: a thief
     * holding it could otherwise point it at a relay of their own.
     */
    @Synchronized
    fun pair(link: PairingLink): Pairing {
        check(store.read() == null) { "The phone is paired already" }
        val pairing = Pairing(link.origin, client.pair(link, newKey()))
        store.save(pairing)
        return pairing
    }
}
