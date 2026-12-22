package br.com.roubarammeucelular.feature.pairing

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import br.com.roubarammeucelular.CrashLogger
import br.com.roubarammeucelular.R
import br.com.roubarammeucelular.core.PairingFailure
import br.com.roubarammeucelular.core.PairingFlow
import br.com.roubarammeucelular.core.PairingLink
import br.com.roubarammeucelular.core.PairingState
import br.com.roubarammeucelular.feature.settings.QrScanner
import br.com.roubarammeucelular.ui.MySmallTitleScaffold
import kotlinx.coroutines.flow.StateFlow

@Composable
fun PairingScreen(flow: PairingFlow, states: StateFlow<PairingState>, onNavigateUp: () -> Unit) {
    val state by states.collectAsStateWithLifecycle()
    MySmallTitleScaffold(R.string.pair_phone, onNavigateUp) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            val now = state
            if (now == PairingState.Scanning) {
                QrScanner(
                    hint = R.string.pair_phone_hint,
                    invalid = R.string.pair_phone_other_qr,
                    decode = ::readPairingLink,
                    onResult = flow::pair
                )
            } else {
                Spacer(Modifier.height(24.dp))
                if (now == PairingState.Pairing) {
                    CircularProgressIndicator()
                    Spacer(Modifier.height(16.dp))
                }
                // One text for every state, because a screen reader announces a text that changes.
                Text(
                    now.message(),
                    Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    color = if (now is PairingState.Failed) MaterialTheme.colorScheme.error else Color.Unspecified
                )
                if (now is PairingState.Failed) {
                    Spacer(Modifier.height(12.dp))
                    Button(flow::scanAgain) { Text(stringResource(R.string.pair_phone_again)) }
                }
            }
        }
    }
}

/** Logs a wrong QR code without its text, which could hold a pairing code. */
private fun readPairingLink(qrCode: ByteArray): PairingLink? {
    val link = PairingLink.parse(qrCode.toString(Charsets.ISO_8859_1))
    if (link == null) CrashLogger.log(IllegalArgumentException("The scanned QR code is not a pairing link"))
    return link
}

@Composable
private fun PairingState.message() = when (this) {
    PairingState.Scanning -> stringResource(R.string.pair_phone_hint)
    PairingState.Pairing -> stringResource(R.string.pair_phone_pairing)
    is PairingState.Paired -> stringResource(R.string.pair_phone_done, origin)
    is PairingState.Failed -> stringResource(failure.text)
}

private val PairingFailure.text: Int
    get() = when (this) {
        PairingFailure.CODE_NOT_VALID -> R.string.pair_phone_code_not_valid
        PairingFailure.NO_ANSWER -> R.string.pair_phone_no_answer
        PairingFailure.NOT_SECURE -> R.string.pair_phone_not_secure
        PairingFailure.OTHER -> R.string.pair_phone_failed
    }
