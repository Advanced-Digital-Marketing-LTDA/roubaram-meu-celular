package br.com.roubarammeucelular.core

import net.jqwik.api.ForAll
import net.jqwik.api.Property
import net.jqwik.api.constraints.CharRange
import net.jqwik.api.constraints.Chars
import net.jqwik.api.constraints.IntRange
import net.jqwik.api.constraints.StringLength
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class PairingLinkTest {
    private val code = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJ0123-_9"

    @Test
    fun `reads the relay's address and the code`() {
        assertEquals(PairingLink("https://relay.example", code), PairingLink.parse("https://relay.example/parear#$code"))
    }

    @Test
    fun `refuses any other text`() {
        listOf(
            "",
            code,
            "http://relay.example/parear#$code",
            "https://relay.example/parear",
            "https://relay.example/parear#",
            "https://relay.example/parear#${code.drop(1)}",
            "https://relay.example/parear#${code}a",
            "https://relay.example/parear#${code.drop(1)}=",
            "https://relay.example/outra#$code",
            "https://relay.example/parear?a=1#$code",
            "https://user@relay.example/parear#$code",
            "https:///parear#$code",
            "https://relay.example:/parear#$code",
            " https://relay.example/parear#$code",
            "https://relay.example/parear#$code\n"
        ).forEach { assertNull(PairingLink.parse(it), it) }
    }

    @Property
    fun `reads back every address and code the relay can make`(
        @ForAll @StringLength(min = 1, max = 40) @CharRange(from = 'a', to = 'z') @Chars('.', '-', '0', '9') host: String,
        @ForAll @IntRange(min = 1, max = 65535) port: Int,
        @ForAll @StringLength(43) @CharRange(from = 'a', to = 'z') @Chars('A', 'Z', '0', '9', '-', '_') anyCode: String
    ) {
        for (origin in listOf("https://$host", "https://$host:$port")) {
            assertEquals(PairingLink(origin, anyCode), PairingLink.parse("$origin/parear#$anyCode"))
        }
    }

    @Property
    fun `a link with one character changed gives no link or one that spells the same text`(
        @ForAll @IntRange(max = 72) place: Int, @ForAll replaced: Boolean, @ForAll other: Char
    ) {
        val good = "https://relay.example/parear#$code"
        val text = good.take(place) + other + good.drop(if (replaced) place + 1 else place)
        val link = PairingLink.parse(text)
        if (link != null) assertEquals(text, "${link.origin}/parear#${link.code}")
    }
}
