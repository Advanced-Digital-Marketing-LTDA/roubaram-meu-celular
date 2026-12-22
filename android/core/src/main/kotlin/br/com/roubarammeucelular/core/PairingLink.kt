package br.com.roubarammeucelular.core

/** What the QR code on the relay's /parear page holds: the relay's address and a code that pairs one phone. */
data class PairingLink(val origin: String, val code: String) {
    companion object {
        // The relay writes a 256-bit code in 43 base64url characters.
        private val FORMAT = Regex("(https://[a-z0-9.-]+(?::[0-9]+)?)/parear#([A-Za-z0-9_-]{43})")

        /** Gives null for the text of any other QR code. */
        fun parse(text: String): PairingLink? = FORMAT.matchEntire(text)?.let { PairingLink(it.groupValues[1], it.groupValues[2]) }
    }
}
