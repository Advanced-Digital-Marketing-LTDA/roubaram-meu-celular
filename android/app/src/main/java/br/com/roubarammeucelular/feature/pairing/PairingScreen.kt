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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import br.com.roubarammeucelular.R
import br.com.roubarammeucelular.core.PairingFailure
import br.com.roubarammeucelular.core.PairingLink
import br.com.roubarammeucelular.feature.settings.QrScanner
import br.com.roubarammeucelular.ui.MySmallTitleScaffold

@Composable
fun PairingScreen(flow: PairingFlow, onNavigateUp: () -> Unit) {
    val state by flow.state.collectAsStateWithLifecycle()
    MySmallTitleScaffold(R.string.pair_phone, onNavigateUp) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            when (val now = state) {
                PairingState.Scanning -> QrScanner(
                    hint = R.string.pair_phone_hint,
                    invalid = R.string.pair_phone_other_qr,
                    decode = { PairingLink.parse(it.toString(Charsets.ISO_8859_1)) },
                    onResult = flow::pair
                )
                PairingState.Pairing -> {
                    Spacer(Modifier.height(48.dp))
                    CircularProgressIndicator()
                    Spacer(Modifier.height(16.dp))
                    Text(stringResource(R.string.pair_phone_pairing))
                }
                is PairingState.Paired -> {
                    Spacer(Modifier.height(24.dp))
                    Text(stringResource(R.string.pair_phone_done, now.origin))
                }
                is PairingState.Failed -> {
                    Spacer(Modifier.height(24.dp))
                    Text(stringResource(now.failure.text), color = MaterialTheme.colorScheme.error)
                    Spacer(Modifier.height(12.dp))
                    Button(flow::scanAgain) { Text(stringResource(R.string.pair_phone_again)) }
                }
            }
        }
    }
}

private val PairingFailure.text: Int
    get() = when (this) {
        PairingFailure.CODE_NOT_VALID -> R.string.pair_phone_code_not_valid
        PairingFailure.NO_ANSWER -> R.string.pair_phone_no_answer
        PairingFailure.NOT_SECURE -> R.string.pair_phone_not_secure
        PairingFailure.OTHER -> R.string.pair_phone_failed
    }
