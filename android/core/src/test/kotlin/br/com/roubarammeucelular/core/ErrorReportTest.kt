package br.com.roubarammeucelular.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import net.jqwik.api.ForAll
import net.jqwik.api.Property
import net.jqwik.api.constraints.IntRange
import net.jqwik.api.constraints.LongRange
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import java.time.Instant

class ErrorReportTest {
    private val time = Instant.parse("2026-12-21T12:00:00Z")

    private fun parse(line: String) = Json.parseToJsonElement(line).jsonObject

    @Test
    fun `reports the error, thread, time, causes and stack`() {
        val error = IllegalStateException("broken", java.io.IOException("disk", ArithmeticException()))
        val entry = parse(ErrorReport.toJson(time, "main", error))

        assertEquals("error", entry["level"]!!.jsonPrimitive.content)
        assertEquals("2026-12-21T12:00:00Z", entry["time"]!!.jsonPrimitive.content)
        assertEquals("main", entry["thread"]!!.jsonPrimitive.content)
        assertEquals("java.lang.IllegalStateException", entry["name"]!!.jsonPrimitive.content)
        assertEquals("broken", entry["message"]!!.jsonPrimitive.content)
        assertEquals(
            listOf("java.io.IOException", "java.lang.ArithmeticException"),
            entry["causes"]!!.jsonArray.map { it.jsonPrimitive.content }
        )
        assertEquals(error.stackTraceToString(), entry["stack"]!!.jsonPrimitive.content)
    }

    @Test
    fun `reports a missing message as null`() {
        assertEquals(JsonNull, parse(ErrorReport.toJson(time, "main", RuntimeException()))["message"])
    }

    @Test
    fun `stops at a cause loop`() {
        val first = RuntimeException("first")
        val second = IllegalArgumentException("second", first)
        first.initCause(second)
        assertEquals(listOf("java.lang.IllegalArgumentException", "java.lang.RuntimeException"), ErrorReport.causes(first))
    }

    @Test
    fun `lists no causes for an error without one`() {
        assertEquals(emptyList<String>(), ErrorReport.causes(Error("alone")))
    }

    @Property
    fun `any message and thread name give one line of JSON that keeps them`(
        @ForAll message: String,
        @ForAll thread: String,
        @ForAll @LongRange(min = 0, max = 4_102_444_800) seconds: Long
    ) {
        val at = Instant.ofEpochSecond(seconds)
        val line = ErrorReport.toJson(at, thread, RuntimeException(message))
        assertFalse(line.contains('\n'))
        val entry = parse(line)
        assertEquals(message, entry["message"]!!.jsonPrimitive.content)
        assertEquals(thread, entry["thread"]!!.jsonPrimitive.content)
        assertEquals(at.toString(), entry["time"]!!.jsonPrimitive.content)
    }

    @Property
    fun `a chain of any depth lists every cause once, in order`(@ForAll @IntRange(min = 0, max = 30) depth: Int) {
        var error: Throwable = IllegalStateException("root")
        repeat(depth) { error = RuntimeException("level $it", error) }
        val expected = List(depth) { "java.lang.RuntimeException" }.drop(1) +
            if (depth > 0) listOf("java.lang.IllegalStateException") else emptyList()
        assertEquals(expected, ErrorReport.causes(error))
    }
}
