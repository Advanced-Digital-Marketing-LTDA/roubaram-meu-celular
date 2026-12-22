package br.com.roubarammeucelular.feature.pairing

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import br.com.roubarammeucelular.core.PhoneKey
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec

/** A key made in Android's Keystore, which never gives the private key out, not even to this app. */
class KeystoreKey private constructor(private val pair: KeyPair) : PhoneKey {
    override val publicKey: ByteArray = pair.public.encoded

    override fun sign(text: ByteArray): ByteArray = Signature.getInstance("SHA256withECDSA").run {
        initSign(pair.private)
        update(text)
        sign()
    }

    companion object {
        private const val ALIAS = "relay"

        /** Makes a new key in place of any earlier one. It works while the phone is locked, as a stolen phone is. */
        fun create(): KeystoreKey {
            val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
            generator.initialize(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
                    .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .build()
            )
            return KeystoreKey(generator.generateKeyPair())
        }
    }
}
