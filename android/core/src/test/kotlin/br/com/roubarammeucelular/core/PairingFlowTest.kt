package br.com.roubarammeucelular.core

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CyclicBarrier
import kotlin.concurrent.thread

class PairingFlowTest {
    @TempDir
    lateinit var folder: File

    private var status = 201
    private val waiting = CopyOnWriteArrayList<Runnable>()
    private val logged = mutableListOf<Throwable>()
    private val shown = CopyOnWriteArrayList<PairingState>()
    private val link = PairingLink("https://relay.example", "the-code")
    private val paired = PairingState.Paired(link.origin)

    private inner class Answer(url: URL) : HttpURLConnection(url) {
        override fun connect() = Unit
        override fun disconnect() = Unit
        override fun usingProxy() = false
        override fun getOutputStream() = ByteArrayOutputStream()
        override fun getResponseCode() = status
        override fun getInputStream() = ByteArrayInputStream("""{"phoneId":"7f9f7a40-d27d-49c3-a613-84719b118924"}""".encodeToByteArray())
    }

    private fun flow() = PairingFlow(
        PhonePairing(PairingStore(folder), ::TestKey, RelayClient(open = { Answer(it) })), waiting::add, logged::add, shown::add
    )

    private fun finish() = waiting.removeAt(0).run()

    @Test
    fun `scans, pairs in the background and is paired from then on`() {
        val flow = flow()
        assertEquals(listOf<PairingState>(PairingState.Scanning), shown)
        flow.pair(link)
        assertEquals(PairingState.Pairing, shown.last())
        finish()
        assertEquals(link.origin, (shown.last() as PairingState.Paired).origin)
        shown.clear()
        flow().pair(link)
        assertEquals(listOf<PairingState>(paired), shown)
        assertEquals(0, waiting.size)
        assertEquals(0, logged.size)
    }

    @Test
    fun `logs and shows a failure, then scans again when asked`() {
        status = 403
        val flow = flow()
        flow.pair(link)
        finish()
        assertEquals(PairingState.Failed(PairingFailure.CODE_NOT_VALID), shown.last())
        assertEquals(403, (logged.single() as RelayRefusal).status)
        flow.pair(link)
        assertEquals(0, waiting.size)
        status = 201
        flow.scanAgain()
        assertEquals(PairingState.Scanning, shown.last())
        flow.pair(link)
        finish()
        assertEquals(paired, shown.last())
    }

    @Test
    fun `scans again only after a failure`() {
        val flow = flow()
        flow.pair(link)
        flow.scanAgain()
        assertEquals(PairingState.Pairing, shown.last())
        finish()
        flow.scanAgain()
        assertEquals(paired, shown.last())
    }

    @Test
    fun `codes scanned at the same moment start one try`() {
        repeat(200) {
            waiting.clear()
            val flow = flow()
            val together = CyclicBarrier(4)
            List(4) { thread { together.await(); flow.pair(link) } }.forEach { it.join() }
            assertEquals(1, waiting.size)
        }
    }
}
