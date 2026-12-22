package br.com.roubarammeucelular.core

import java.util.concurrent.Executor

sealed interface PairingState {
    data object Scanning : PairingState
    data object Pairing : PairingState
    data class Paired(val origin: String) : PairingState
    data class Failed(val failure: PairingFailure) : PairingState
}

/**
 * Takes the phone from scanning to paired, one try at a time, and [show]s each state, the first one included. Keep one
 * for the whole app, not one per screen: then leaving the screen while the phone pairs loses nothing.
 */
class PairingFlow(
    private val pairing: PhonePairing,
    private val background: Executor,
    private val log: (Exception) -> Unit,
    private val show: (PairingState) -> Unit
) {
    private var state = pairing.store.read()?.let { PairingState.Paired(it.origin) } ?: PairingState.Scanning

    init {
        show(state)
    }

    @Synchronized
    fun pair(link: PairingLink) {
        if (state != PairingState.Scanning) return
        moveTo(PairingState.Pairing)
        background.execute { moveTo(tryToPair(link)) }
    }

    @Synchronized
    fun scanAgain() {
        if (state is PairingState.Failed) moveTo(PairingState.Scanning)
    }

    private fun tryToPair(link: PairingLink): PairingState = try {
        PairingState.Paired(pairing.pair(link).origin)
    } catch (error: Exception) {
        log(error)
        PairingState.Failed(PairingFailure.of(error))
    }

    @Synchronized
    private fun moveTo(next: PairingState) {
        state = next
        show(next)
    }
}
