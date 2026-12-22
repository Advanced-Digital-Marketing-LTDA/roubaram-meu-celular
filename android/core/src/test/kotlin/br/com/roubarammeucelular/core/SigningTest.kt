package br.com.roubarammeucelular.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import net.jqwik.api.ForAll
import net.jqwik.api.Property
import net.jqwik.api.constraints.LongRange
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.util.Base64

class SigningTest {
    private val key = TestKey()

    @Test
    fun `a pairing request holds the code, the public key and a signature over both`() {
        val body = Json.parseToJsonElement(pairingBody("the-code", key).decodeToString()).jsonObject.mapValues { it.value.jsonPrimitive.content }
        assertEquals(setOf("code", "publicKey", "signature"), body.keys)
        assertEquals("the-code", body["code"])
        val publicKey = body.getValue("publicKey")
        // The relay refuses the key in any other spelling, such as without the padding.
        assertEquals(Base64.getEncoder().encodeToString(key.publicKey), publicKey)
        assertTrue(key.signed("RMC1-PAIR\nthe-code\n$publicKey", Base64.getDecoder().decode(body["signature"])))
    }

    @Test
    fun `a signed request names the phone and number and signs every part the relay checks`() {
        val headers = signedHeaders(key, "phone-1", 7, "POST", "/api/v1/events?a=1", "{}".toByteArray())
        assertEquals(setOf("x-rmc-phone", "x-rmc-number", "x-rmc-signature"), headers.keys)
        assertEquals("phone-1", headers["x-rmc-phone"])
        assertEquals("7", headers["x-rmc-number"])
        // The SHA-256 of {} in lowercase hex.
        val text = "RMC1\nPOST\n/api/v1/events?a=1\nphone-1\n7\n44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a"
        assertTrue(key.signed(text, Base64.getDecoder().decode(headers["x-rmc-signature"])))
    }

    @Property(tries = 100)
    fun `a signature fits only the body and number it was made for`(@ForAll body: ByteArray, @ForAll @LongRange(min = 1, max = 9_007_199_254_740_991) number: Long) {
        val signature = Base64.getDecoder().decode(signedHeaders(key, "p", number, "PUT", "/a", body)["x-rmc-signature"])
        fun text(aNumber: Long, aBody: ByteArray) = "RMC1\nPUT\n/a\np\n$aNumber\n" +
            java.security.MessageDigest.getInstance("SHA-256").digest(aBody).joinToString("") { "%02x".format(it) }
        assertTrue(key.signed(text(number, body), signature))
        assertFalse(key.signed(text(number + 1, body), signature))
        assertFalse(key.signed(text(number, body + 0), signature))
    }
}
