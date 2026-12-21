package br.com.roubarammeucelular.core

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Instant
import java.util.Collections
import java.util.IdentityHashMap

/** Turns an uncaught error into one JSON line for the log. */
object ErrorReport {
    fun causes(error: Throwable): List<String> {
        val seen = Collections.newSetFromMap(IdentityHashMap<Throwable, Boolean>())
        val names = mutableListOf<String>()
        var next = error.cause
        while (next != null && seen.add(next)) {
            names += next.javaClass.name
            next = next.cause
        }
        return names
    }

    fun toJson(time: Instant, thread: String, error: Throwable): String = buildJsonObject {
        put("level", "error")
        put("time", time.toString())
        put("thread", thread)
        put("name", error.javaClass.name)
        put("message", error.message)
        put("causes", JsonArray(causes(error).map(::JsonPrimitive)))
        put("stack", error.stackTraceToString())
    }.toString()
}
