package br.com.roubarammeucelular.feature.pairing

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import br.com.roubarammeucelular.CrashLogger
import br.com.roubarammeucelular.core.PairingFailure
import br.com.roubarammeucelular.core.PairingLink
import br.com.roubarammeucelular.core.PhonePairing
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

class PairingViewModel(private val pairing: PhonePairing) : ViewModel() {
    private val mutableState = MutableStateFlow(
        pairing.store.read()?.let { PairingState.Paired(it.origin) } ?: PairingState.Scanning
    )
    val state: StateFlow<PairingState> = mutableState

    fun pair(link: PairingLink) {
        if (!mutableState.compareAndSet(PairingState.Scanning, PairingState.Pairing)) return
        viewModelScope.launch(Dispatchers.IO) {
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
