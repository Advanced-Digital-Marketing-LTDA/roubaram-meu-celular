package br.com.roubarammeucelular.core

import com.sun.management.UnixOperatingSystemMXBean
import net.jqwik.api.ForAll
import net.jqwik.api.Property
import net.jqwik.api.constraints.Size
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.io.IOException
import java.lang.management.ManagementFactory
import java.nio.file.Files
import java.util.concurrent.Callable
import java.util.concurrent.Executors

class PairingStoreTest {
    @TempDir
    lateinit var folder: File

    private val pairing = Pairing("https://relay.example", "7f9f7a40-d27d-49c3-a613-84719b118924")

    @Test
    fun `holds no pairing at first, then keeps the one saved`() {
        assertNull(PairingStore(folder).read())
        PairingStore(folder).save(pairing)
        assertEquals(pairing, PairingStore(folder).read())
    }

    @Test
    fun `replaces a file left half written`() {
        folder.resolve("pairing.json.new").writeText("x".repeat(5000))
        PairingStore(folder).save(pairing)
        assertEquals(pairing, PairingStore(folder).read())
    }

    @Test
    fun `fails when the pairing cannot be put in place`() {
        folder.resolve("pairing.json/in the way").mkdirs()
        assertThrows(IOException::class.java) { PairingStore(folder).save(pairing) }
    }

    @Test
    fun `is not paired when request numbers cannot be kept`() {
        folder.resolve("request-number").mkdirs()
        assertThrows(IOException::class.java) { PairingStore(folder).save(pairing) }
        assertNull(PairingStore(folder).read())
    }

    @Test
    fun `fails when the saved pairing cannot be read`() {
        folder.resolve("pairing.json").writeText("{")
        assertThrows(IllegalArgumentException::class.java) { PairingStore(folder).read() }
    }

    @Test
    fun `gives no number before the phone is paired`() {
        assertThrows(IOException::class.java) { PairingStore(folder).nextNumber() }
        assertThrows(IOException::class.java) { PairingStore(folder).nextNumber() }
    }

    @Test
    fun `starts at 1 again for a new pairing`() {
        val store = PairingStore(folder)
        store.save(pairing)
        assertEquals(listOf(1L, 2L), List(2) { store.nextNumber() })
        store.save(pairing)
        assertEquals(1L, store.nextNumber())
    }

    @Test
    fun `leaves no file open`() {
        val system = ManagementFactory.getOperatingSystemMXBean() as UnixOperatingSystemMXBean
        val store = PairingStore(folder)
        store.save(pairing)
        val before = system.openFileDescriptorCount
        repeat(500) { store.nextNumber() }
        val opened = system.openFileDescriptorCount - before
        assertTrue(opened < 250) { "$opened files left open" }
    }

    @Test
    fun `gives no number twice to threads that ask at once`() {
        val store = PairingStore(folder)
        store.save(pairing)
        val threads = Executors.newFixedThreadPool(8)
        val numbers = threads.invokeAll(List(400) { Callable { store.nextNumber() } }).map { it.get() }
        threads.shutdown()
        assertEquals((1L..400L).toList(), numbers.sorted())
    }

    @Property(tries = 50)
    fun `counts on without a gap or repeat however often the app restarts`(@ForAll @Size(max = 40) restarts: List<Boolean>) {
        val place = Files.createTempDirectory("numbers").toFile()
        var store = PairingStore(place)
        store.save(pairing)
        val numbers = restarts.map { restart ->
            if (restart) store = PairingStore(place)
            store.nextNumber()
        }
        place.deleteRecursively()
        assertEquals((1L..restarts.size).toList(), numbers)
    }
}
