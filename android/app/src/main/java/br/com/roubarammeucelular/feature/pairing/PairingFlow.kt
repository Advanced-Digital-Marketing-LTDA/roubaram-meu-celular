package br.com.roubarammeucelular.feature.pairing

import br.com.roubarammeucelular.CrashLogger
import br.com.roubarammeucelular.core.PairingFailure
import br.com.roubarammeucelular.core.PairingLink
import br.com.roubarammeucelular.core.PhonePairing
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

sealed interface PairingState {
    data object Scanning : PairingState
    data object Pairing : PairingState
    data class Paired(val origin: String) : PairingState
    data class Failed(val failure: PairingFailure) : PairingState
}

/** Belongs to the app and not to the screen, so leaving the screen while the phone pairs loses nothing. */
class PairingFlow(private val pairing: PhonePairing) {
    private val scope = CoroutineScope(Dispatchers.IO)
    private val mutableState = MutableStateFlow(
        pairing.store.read()?.let { PairingState.Paired(it.origin) } ?: PairingState.Scanning
    )
    val state: StateFlow<PairingState> = mutableState

    fun pair(link: PairingLink) {
        if (!mutableState.compareAndSet(PairingState.Scanning, PairingState.Pairing)) return
        scope.launch {
            mutableState.value = try {
                PairingState.Paired(pairing.pair(link).origin)
            } catch (error: Exception) {
                CrashLogger.log(error)
                PairingState.Failed(PairingFailure.of(error))
            }
        }
    }

    fun scanAgain() {
        mutableState.value = PairingState.Scanning
    }
}
