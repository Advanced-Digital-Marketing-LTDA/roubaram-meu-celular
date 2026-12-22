package br.com.roubarammeucelular.core

import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec

/** A P-256 key in memory, standing in for the one in the phone's secure hardware. */
class TestKey : PhoneKey {
    private val pair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()

    override val publicKey: ByteArray = pair.public.encoded

    override fun sign(text: ByteArray): ByteArray =
        Signature.getInstance("SHA256withECDSA").run { initSign(pair.private); update(text); sign() }

    fun signed(text: String, signature: ByteArray): Boolean =
        Signature.getInstance("SHA256withECDSA").run { initVerify(pair.public); update(text.toByteArray()); verify(signature) }
}
