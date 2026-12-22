package br.com.roubarammeucelular.core

import com.sun.net.httpserver.HttpServer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.SocketTimeoutException
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

class RelayTest {
    private class Received(val method: String, val path: String, val contentType: String?, val body: String)

    @TempDir
    lateinit var folder: File

    private val phoneId = "7f9f7a40-d27d-49c3-a613-84719b118924"
    private val received = CopyOnWriteArrayList<Received>()
    private var status = 201
    private var answer = """{"phoneId":"$phoneId"}"""
    private val server = HttpServer.create(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0).apply {
        createContext("/") { exchange ->
            received += Received(
                exchange.requestMethod, exchange.requestURI.toString(),
                exchange.requestHeaders.getFirst("Content-Type"), exchange.requestBody.readBytes().decodeToString()
            )
            exchange.responseHeaders.add("Location", "/elsewhere")
            exchange.sendResponseHeaders(status, answer.length.toLong())
            exchange.responseBody.use { it.write(answer.toByteArray()) }
        }
        start()
    }
    private val link = PairingLink("http://127.0.0.1:${server.address.port}", "the-code")

    @AfterEach
    fun stop() = server.stop(0)

    @Test
    fun `pairs with a new key and keeps what the relay answered`() {
        val key = TestKey()
        val store = PairingStore(folder)
        val pairing = PhonePairing(store, { key }).pair(link)

        assertEquals(Pairing(link.origin, phoneId), pairing)
        assertEquals(pairing, store.read())
        assertEquals(1L, store.nextNumber())
        val request = received.single()
        assertEquals("POST", request.method)
        assertEquals("/api/v1/pair", request.path)
        assertEquals("application/json", request.contentType)
        val body = Json.parseToJsonElement(request.body).jsonObject
        assertEquals("the-code", body["code"]!!.jsonPrimitive.content)
        assertArrayEquals(key.publicKey, Base64.getDecoder().decode(body["publicKey"]!!.jsonPrimitive.content))
    }

    @Test
    fun `makes a new key for each try`() {
        var keys = 0
        val pairing = PhonePairing(PairingStore(folder), { keys++; TestKey() })
        status = 403
        assertThrows(RelayRefusal::class.java) { pairing.pair(link) }
        status = 201
        pairing.pair(link)
        assertEquals(2, keys)
    }

    @Test
    fun `a paired phone keeps its key, its pairing and its silence`() {
        val store = PairingStore(folder)
        val first = Pairing("https://relay.example", "first")
        store.save(first)
        var keys = 0
        assertThrows(IllegalStateException::class.java) { PhonePairing(store, { keys++; TestKey() }).pair(link) }
        assertEquals(0, keys)
        assertEquals(first, store.read())
        assertEquals(0, received.size)
    }

    @Test
    fun `a refusal keeps nothing and says why`() {
        status = 403
        answer = """{"message":"Pairing code is not valid"}"""
        val store = PairingStore(folder)
        val refusal = assertThrows(RelayRefusal::class.java) { PhonePairing(store, ::TestKey).pair(link) }
        assertEquals(403, refusal.status)
        assertEquals("""The relay answered 403: {"message":"Pairing code is not valid"}""", refusal.message)
        assertNull(store.read())
        assertEquals(PairingFailure.CODE_NOT_VALID, PairingFailure.of(refusal))
    }

    @Test
    fun `does not follow the relay to another address or take another success`() {
        for (other in listOf(200, 302, 307)) {
            status = other
            received.clear()
            assertEquals(other, assertThrows(RelayRefusal::class.java) { RelayClient().pair(link, TestKey()) }.status)
            assertEquals(listOf("/api/v1/pair"), received.map { it.path })
        }
    }

    @Test
    fun `refuses an answer without a phone id`() {
        for (other in listOf("{}", """{"phoneId":7}""", """{"phoneId":"$phoneId "}""", "[]", "<html>", "")) {
            answer = other
            val error = assertThrows(IllegalArgumentException::class.java, { RelayClient().pair(link, TestKey()) }, other)
            assertEquals(PairingFailure.OTHER, PairingFailure.of(error))
        }
    }

    @Test
    fun `reports a relay it cannot reach`() {
        server.stop(0)
        val error = assertThrows(NoAnswer::class.java) { RelayClient().pair(link, TestKey()) }
        assertInstanceOf(IOException::class.java, error.cause)
        assertEquals(PairingFailure.NO_ANSWER, PairingFailure.of(error))
    }

    @Test
    fun `sends the code once when the answer is lost`() {
        val asked = AtomicInteger()
        ServerSocket(0, 5, InetAddress.getLoopbackAddress()).use { socket ->
            thread(isDaemon = true) {
                while (!socket.isClosed) runCatching {
                    socket.accept().use { it.getInputStream().read(); asked.incrementAndGet() }
                }
            }
            assertThrows(NoAnswer::class.java) { RelayClient().pair(PairingLink("http://127.0.0.1:${socket.localPort}", "the-code"), TestKey()) }
        }
        assertEquals(1, asked.get())
    }

    @Test
    fun `gives up on a relay that never answers`() {
        lateinit var used: HttpURLConnection
        ServerSocket(0, 5, InetAddress.getLoopbackAddress()).use { socket ->
            val client = RelayClient(timeoutMs = 300) { url -> url.openConnection().also { used = it as HttpURLConnection } }
            val error = assertThrows(NoAnswer::class.java) { client.pair(PairingLink("http://127.0.0.1:${socket.localPort}", "the-code"), TestKey()) }
            assertInstanceOf(SocketTimeoutException::class.java, error.cause)
        }
        assertEquals(300, used.connectTimeout)
        // Android would otherwise send the code on to wherever the relay points.
        assertFalse(used.instanceFollowRedirects)
    }

    @Test
    fun `any other error is told apart from the relay's`() {
        assertEquals(PairingFailure.OTHER, PairingFailure.of(RelayRefusal(500, null)))
        assertEquals(PairingFailure.OTHER, PairingFailure.of(IOException("disk")))
    }
}
